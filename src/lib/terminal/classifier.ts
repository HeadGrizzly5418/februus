/**
 * Terminal_Command_Classifier — единая точка для UI и Terminal_Bridge,
 * принимающая решение о том, что делать с командой, которую LLM
 * (любой провайдер: локальный Ollama, OpenAI, Anthropic, OpenRouter)
 * хочет выполнить через `<run_command>` или эквивалент.
 *
 * Защита **провайдер-агностична**: классификатор не знает и не должен
 * знать, кто сгенерировал команду. Все source'ы попадают в одну
 * воронку.
 *
 * Возвращает структурированное решение, которое потребляет:
 *   - UI (`TerminalConfirm` модалка): какой baseline-цвет, какое
 *     предупреждение, нужен ли toggle «Я понимаю риски».
 *   - Bridge (`electron/lib/terminal/bridge.ts`): нужно ли вообще
 *     дойти до confirmation flow или сразу отклонить.
 *
 * Чистая функция; никакого IPC.
 */

import { matchesBlacklist } from './blacklist'
import { isReadOnlyCommand } from './readOnly'
import { getAllDestructiveWarnings } from './destructiveWarning'
import { extractCommandCommentLabel } from './commentLabel'

/** Уровень опасности команды. Влияет на UI-обвёртку и логику bridge'а. */
export type TerminalRiskLevel =
  | 'blocked' // Жёстко запрещено (blacklist) — confirm не предлагается.
  | 'destructive' // Опасные операции (rm -rf, git push --force, kubectl delete).
  | 'mutating' // Любая команда не из read-only allowlist'а.
  | 'read_only' // Безопасное чтение (ls, cat, git status, npm list).

/**
 * Решение классификатора по одной команде.
 *
 * `risk` всегда заполнено; `warnings` пуст для read_only / mutating без
 * known-destructive паттернов.
 */
export interface TerminalDecision {
  /** Категория опасности — см. {@link TerminalRiskLevel}. */
  risk: TerminalRiskLevel
  /**
   * Список предупреждений (русский) для UI. Берётся из
   * {@link getAllDestructiveWarnings} плюс blacklist-причина.
   * Пустой массив, если опасностей не обнаружено.
   */
  warnings: string[]
  /**
   * Подсказка-аннотация из первой строки-комментария команды
   * (`# что делает эта команда`). Может использоваться UI для
   * заголовка confirmation-карточки. `null` если нет комментария.
   */
  label: string | null
  /**
   * Может ли Terminal_Bridge выполнить команду АВТОМАТИЧЕСКИ без
   * confirmation, при условии что пользователь включил соответствующий
   * флаг (`autoConfirm.run_command_read_only` или эквивалент в
   * SubsystemFlags)?
   *
   * `true` только когда `risk === 'read_only'` И `warnings.length === 0`.
   */
  autoApprovable: boolean
  /**
   * Если `risk === 'blocked'` — короткое объяснение, которое UI
   * покажет вместо confirmation-карточки. `null` для остальных.
   */
  blockedReason: string | null
}

/**
 * Главный exported-помощник. Дёшево и детерминирован — no-throw,
 * никаких сетевых/fs-обращений.
 *
 * @param command Полная строка команды как её прислал LLM.
 * @returns Структурированное решение для UI/Bridge.
 */
export function classifyTerminalCommand(command: string): TerminalDecision {
  const label = extractCommandCommentLabel(command) ?? null

  // 1) Blacklist — всегда побеждает. Команда не дойдёт до пользователя.
  if (matchesBlacklist(command)) {
    return {
      risk: 'blocked',
      warnings: ['Команда заблокирована безопасностью (blacklist)'],
      label,
      autoApprovable: false,
      blockedReason:
        'Эта команда соответствует одному из blacklist-паттернов ' +
        '(удаление системных директорий, изменение прав root, fork ' +
        'bomb, перенаправление в /dev/sda и т.п.). Запуск отклонён.',
    }
  }

  // 2) Destructive-предупреждения (информационные).
  const destructive = getAllDestructiveWarnings(command)

  // 3) Read-only классификация.
  const readOnly = isReadOnlyCommand(command)

  if (readOnly && destructive.length === 0) {
    return {
      risk: 'read_only',
      warnings: [],
      label,
      autoApprovable: true,
      blockedReason: null,
    }
  }

  // 4) Если есть destructive-маркер — повышаем до 'destructive',
  //    даже если head-token формально read-only (например, кто-то
  //    написал `git status && rm -rf .` — мы это уже отбросим в
  //    isReadOnlyCommand из-за `&&`, но defence-in-depth).
  if (destructive.length > 0) {
    return {
      risk: 'destructive',
      warnings: destructive,
      label,
      autoApprovable: false,
      blockedReason: null,
    }
  }

  // 5) Default: mutating — что-то не из allowlist'а, без known-destructive
  //    паттернов. Требует обычного confirmation, без warning-отметки.
  return {
    risk: 'mutating',
    warnings: [],
    label,
    autoApprovable: false,
    blockedReason: null,
  }
}
