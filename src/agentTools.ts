import type { AgentStep, FileNode } from './types'
import type { ToolCall } from './agent'
import { resolveEditPath, flattenTreePaths } from './codeBlocks'
import { normalizeToolSubdirPath, relativePath } from './utils'
import { memorySave, memoryRecall } from './lib/memory/memoryWriter'
import {
  parseSkill,
  SkillParseError,
  type SkillFrontmatter,
} from './lib/skills/skillFrontmatterCodec'
import {
  listSkills,
  readSkill,
  type SkillFileRef,
} from './lib/skills/skills'
import { PathSandboxError } from './lib/sandbox/pathSandbox'
import { findSymbolInWorkspace } from './lib/analysis/findSymbol'
import { useStore } from './store'
import {
  confirmAndRunShell,
  formatShellObservation,
  shouldAutoRunShell,
} from './lib/terminal/runShell'
import { buildTermRequestOpts } from './lib/terminal/termRequestOpts'
import {
  loadProjectGraph,
  executeGraphQuery,
} from './lib/understand/graphQuery'
import { checkPermission } from './lib/permissionGate'
import { runPreToolHooks, runPostToolHooks } from './lib/pluginHooks'
import { isTasksMdPath, tasksMdRewriteBlockReason } from './lib/buildPlan'
import {
  normalizePlanRunCheckboxNew,
  planRunHasStepArtifact,
  planRunTasksMdReadBlockReason,
  planRunTasksMdStrReplaceBlockReason,
  planRunTasksMdWriteBlockReason,
} from './lib/planRunGuard'
import { studyMutatingToolBlockReason } from './lib/agent/studyMode'
import { parsePlanRunStepId, looksLikeSinglePlanRunStep } from './lib/buildIntent'
import {
  looksLikeTasksMdCheckboxEdit,
  replaceTasksMdCheckbox,
  replaceTasksMdCheckboxResult,
} from './lib/tasksMdReplace'
import {
  resolveSpecFolderRel,
  resolveSpecTasksRelPath,
} from './lib/spec/resolveSpecPath'
import { validatePackageJsonContent } from './lib/packageJsonValidate'
import {
  filterAgentListPaths,
  findFilesInWorkspace,
  sortListForAgentSample,
  summarizeTopLevelDirs,
} from './lib/workspaceSearch'
import { normalizeOpenUrl, openUrlInBrowser } from './lib/openUrl'
import { devServerBlockReason, devServerOpenUrlBlockReason } from './lib/devServerGuard'

async function resolveAgentRelPath(
  ctx: ToolContext,
  relPath: string,
): Promise<string> {
  if (!ctx.projectRoot || !relPath.trim()) return relPath
  const n = relPath.replace(/\\/g, '/')
  if (!/\.februus\/specs\//i.test(n)) return relPath
  if (/tasks\.md$/i.test(n)) {
    return resolveSpecTasksRelPath(ctx.projectRoot, relPath)
  }
  return resolveSpecFolderRel(ctx.projectRoot, relPath.replace(/\/+$/, ''))
}

const MAX_SEARCH_RESULTS = 40
const MAX_LIST = 200
const MAX_READ_BYTES = 256 * 1024

export interface ToolContext {
  projectRoot: string | null
  tree: FileNode[]
  /** existing open editor tabs, used to resolve & snapshot */
  tabs: { path: string; content: string; originalContent: string }[]
  /** Current user message — for plan vs execute tool policy. */
  userTask?: string
  /** Файлы, уже принятые в этой сессии (Plan Run: блок tasks.md до артефакта). */
  changedFiles?: ReadonlySet<string>
  /** Прерывание сессии (кнопка Stop / Esc). */
  abortSignal?: AbortSignal
}

export interface ToolExecution {
  /** AgentStep that should be displayed in the chat. */
  step: AgentStep
  /** Text the model will see in the next prompt as the tool result. */
  observation: string
  /** Whether this tool requires explicit user confirmation before being applied. */
  needsConfirmation: boolean
  /** Snapshot for checkpointing. */
  snapshot?: { path: string; before: string | null }
  /** v0.11 — Payload for terminal confirmation flow. */
  confirmationPayload?: { toolId: string; id: string; cmd: string; decision: any }
}

/**
 * Guard: protect Februus's OWN project files from being clobbered when the
 * agent is pointed at the Februus source tree (e.g. the user asks to build an
 * app while the workspace IS the Februus repo). Detected by Februus-specific
 * marker files. Returns a refusal message (instructing to use a subfolder) or
 * null when the write is allowed.
 */
function februusSelfProtectionNotice(
  callPath: string,
  flat: string[],
  kind: string,
): string | null {
  const normFlat = flat.map((p) => p.replace(/\\/g, '/').toLowerCase())
  const isFebruusRepo =
    normFlat.some((p) => p.endsWith('src/agenttools.ts')) &&
    normFlat.some((p) => p.endsWith('electron/lib/tamperguard.ts'))
  if (!isFebruusRepo) return null
  const rel = callPath.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
  const PROTECTED = new Set([
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    'vitest.config.ts',
    'tsconfig.json',
    'tsconfig.node.json',
    'tailwind.config.cjs',
    'postcss.config.cjs',
    'index.html',
    'electron/main.ts',
    'electron/preload.ts',
  ])
  if (!PROTECTED.has(rel)) return null
  const suggestion = rel.split('/').pop()?.startsWith('package')
    ? 'myapp/package.json'
    : 'myapp/' + rel
  return (
    `[${kind}] ЗАПРЕЩЕНО: "${callPath}" — это файл самого приложения Februus, ` +
    `его нельзя перезаписывать. Новый проект создавай в ОТДЕЛЬНОЙ подпапке, ` +
    `например "${suggestion}". Все файлы нового проекта клади внутрь подпапки (myapp/...).`
  )
}

/** Execute a tool call. For destructive ops (edit/create/delete) we mark them
 *  pending and return immediately — the user will accept/reject from the UI. */
export async function executeTool(call: ToolCall, ctx: ToolContext): Promise<ToolExecution> {
  const mode = useStore.getState().agentMode ?? 'build'
  const permissionPath = 'path' in call ? (call as Record<string, unknown>).path as string ?? '' : ''
  const gateResult = checkPermission({
    toolName: call.kind,
    path: permissionPath,
    mode,
    phase: '',
  })
  if (!gateResult.allowed) {
    return notice(`[${call.kind}] ЗАБЛОКИРОВАНО: ${gateResult.reason ?? 'нет доступа'}`)
  }

  // Plugins: preTool hook
  const hookInput = {
    toolName: call.kind,
    args: extractToolArgs(call),
  }
  const preHook = await runPreToolHooks(hookInput)
  if (preHook.blocked) {
    return notice(`[${call.kind}] Заблокировано плагином.`)
  }

  const result = await executeToolInner(call, ctx)

  // Plugins: postTool hook (только для успешных вызовов)
  if (result.step?.kind !== 'note' && !result.needsConfirmation) {
    const postResult = await runPostToolHooks(hookInput, {
      observation: result.observation,
      blocked: false,
    })
    if (postResult.observation !== result.observation) {
      return { ...result, observation: postResult.observation }
    }
  }
  return result
}

async function executeToolInner(call: ToolCall, ctx: ToolContext): Promise<ToolExecution> {
  switch (call.kind) {
    case 'list': {
      if (!ctx.projectRoot) return notice('Проект не открыт. Попросите пользователя открыть папку.')
      const all = await window.februus.listFiles(ctx.projectRoot)
      let rels = all.map((p) => relativePath(ctx.projectRoot, p))
      // Honor an optional subdirectory filter. Previously the path argument
      // was ignored entirely, so the agent always saw the workspace root and
      // could never inspect a subfolder it had just created.
      let sub = call.path
        ?.replace(/\\/g, '/')
        .replace(/^\.\/?/, '')
        .replace(/^\/+/, '')
        .replace(/\/+$/, '')
      if (sub && ctx.projectRoot) {
        const normalized = normalizeToolSubdirPath(ctx.projectRoot, sub)
        if (!normalized.ok) {
          return notice(`[list] Ошибка: ${normalized.error}`)
        }
        sub = normalized.rel
      }
      if (sub && ctx.projectRoot && /\.februus\/specs\//i.test(sub)) {
        sub = (await resolveSpecFolderRel(ctx.projectRoot, sub))
          .replace(/\\/g, '/')
          .replace(/^\.\/?/, '')
          .replace(/\/+$/, '')
      }
      if (sub) {
        const prefix = sub.toLowerCase() + '/'
        const filtered = rels.filter((p) => {
          const n = p.replace(/\\/g, '/').toLowerCase()
          return n === sub.toLowerCase() || n.startsWith(prefix)
        })
        if (filtered.length === 0) {
          return notice(
            `[list ${sub}] В подпапке "${sub}" нет файлов (или она не существует). ` +
            `Проверь путь относительно корня проекта.`,
          )
        }
        rels = filtered
      }
      let excludedNoise = 0
      if (!sub) {
        const beforeFilter = rels.length
        rels = filterAgentListPaths(rels)
        excludedNoise = beforeFilter - rels.length
      }
      const sorted = sortListForAgentSample(rels)
      const sample = sorted.slice(0, MAX_LIST)
      const dirs = summarizeTopLevelDirs(rels)
      return {
        step: { kind: 'list', root: ctx.projectRoot, count: rels.length, sample },
        observation: formatListObservation(rels.length, sample, {
          dirs,
          sub,
          excludedNoise,
        }),
        needsConfirmation: false,
      }
    }

    case 'find_files': {
      if (!ctx.projectRoot) return notice('Проект не открыт. Попросите пользователя открыть папку.')
      if (!call.pattern.trim()) {
        return notice('[find_files] Ошибка: укажите pattern (имя, glob или regex пути).')
      }
      const all = await window.februus.listFiles(ctx.projectRoot)
      const rels = all.map((p) => relativePath(ctx.projectRoot, p))
      const matches = findFilesInWorkspace(rels, call.pattern, {
        glob: call.glob,
        max: MAX_SEARCH_RESULTS,
        includeFebruus: call.pattern.includes('.februus'),
      })
      return {
        step: { kind: 'find_files', pattern: call.pattern, matches },
        observation: formatFindFilesObservation(call.pattern, call.glob, matches),
        needsConfirmation: false,
      }
    }

    case 'find_symbol': {
      if (!ctx.projectRoot) return notice('Проект не открыт. Попросите пользователя открыть папку.')
      if (!call.name.trim()) {
        return notice('[find_symbol] Ошибка: укажите name (имя класса/функции).')
      }
      const result = await findSymbolInWorkspace(call.name, ctx.projectRoot, ctx.tree)
      return {
        step: {
          kind: 'find_symbol',
          name: call.name,
          hits: result.hits.map((h) => ({
            path: h.path,
            line: h.line,
            preview: `${h.kind} ${h.name}${h.signature}`,
          })),
        },
        observation: `[find_symbol ${call.name}]\n${result.observation}`,
        needsConfirmation: false,
      }
    }

    case 'search': {
      if (!ctx.projectRoot) return notice('Проект не открыт. Попросите пользователя открыть папку.')
      // Empty query returns nothing useful — tell the model.
      if (!call.query.trim()) {
        return notice('[search] Ошибка: пустой запрос. Укажите строку для поиска.')
      }
      const useRag = useStore.getState().flags.rag
      const results = await window.februus.searchWorkspace(ctx.projectRoot, call.query, {
        maxResults: MAX_SEARCH_RESULTS,
        rag: useRag,
        glob: call.glob,
      })
      const trimmed = results.slice(0, MAX_SEARCH_RESULTS).map((r) => ({
        ...r,
        path: relativePath(ctx.projectRoot, r.path),
      }))
      let observation = formatSearchObservation(call.query, call.glob, trimmed)
      if (trimmed.length === 0) {
        const all = await window.februus.listFiles(ctx.projectRoot)
        const rels = all.map((p) => relativePath(ctx.projectRoot, p))
        const pathHits = findFilesInWorkspace(rels, call.query, {
          glob: call.glob,
          max: 12,
        })
        if (pathHits.length > 0) {
          observation +=
            `\n[подсказка] в содержимом ничего, но по ИМЕНИ/ПУТИ найдено ${pathHits.length}:\n` +
            pathHits.join('\n') +
            '\nИспользуй find_files или read_file для этих путей.'
        }
      }
      return {
        step: { kind: 'search', query: call.query, results: trimmed },
        observation,
        needsConfirmation: false,
      }
    }

    case 'read': {
      if (!call.path || !call.path.trim()) {
        return {
          step: { kind: 'read', path: '', bytes: 0, ok: false, error: 'No path specified' },
          observation: '[read] ОШИБКА: путь не указан. Укажи path: "src/file.ts" (относительно корня проекта).',
          needsConfirmation: false,
        }
      }
      const readPath = await resolveAgentRelPath(ctx, call.path)
      const readBlock = planRunTasksMdReadBlockReason(readPath, ctx.userTask ?? null)
      if (readBlock) {
        return {
          step: { kind: 'read', path: readPath, bytes: 0, ok: false, error: 'blocked' },
          observation: readBlock,
          needsConfirmation: false,
        }
      }
      const flat = flattenTreePaths(ctx.tree)
      const abs =
        resolveEditPath(readPath, ctx.projectRoot, ctx.tabs, flat) ?? readPath
      const tab = ctx.tabs.find((t) => t.path === abs)
      if (tab) {
        return {
          step: { kind: 'read', path: readPath, bytes: tab.content.length, ok: true },
          observation: formatReadObservation(readPath, tab.content),
          needsConfirmation: false,
        }
      }
      const r = await window.februus.readFile(abs)
      if (!r.ok || r.content === undefined) {
        return {
          step: {
            kind: 'read',
            path: readPath,
            bytes: 0,
            ok: false,
            error: r.error ?? 'Не удалось прочитать',
          },
          observation: `[read ${readPath}] ОШИБКА: ${r.error ?? 'не удалось прочитать'}`,
          needsConfirmation: false,
        }
      }
      const content = r.content.length > MAX_READ_BYTES
        ? r.content.slice(0, MAX_READ_BYTES) + '\n\n[...файл обрезан]'
        : r.content
      let observation = formatReadObservation(readPath, content)
      if (isTasksMdPath(readPath) && r.content.trim().length >= 80) {
        observation +=
          '\n\n[hint] План уже в system prompt. Следующий tool: write_file исходников по задаче [~], не tasks.md.'
      }
      return {
        step: { kind: 'read', path: readPath, bytes: r.content.length, ok: true },
        observation,
        needsConfirmation: false,
      }
    }

    case 'replace': {
      if (!call.path || !call.path.trim()) {
        return notice('[str_replace] Ошибка: путь не указан. Укажите path: "src/file.ts".')
      }
      const flat = flattenTreePaths(ctx.tree)
      let callPath = call.path
      if (ctx.projectRoot) {
        const normRoot = ctx.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
        const normCall = callPath.replace(/\\/g, '/')
        if (normCall.startsWith(normRoot + '/')) {
          callPath = normCall.slice(normRoot.length + 1)
        } else if (/^[a-zA-Z]:[\\/]/.test(callPath) || callPath.startsWith('/')) {
          return notice(
            `[str_replace] Ошибка: путь "${callPath}" абсолютный и вне проекта. ` +
            `Используй относительный путь от корня проекта.`,
          )
        }
        callPath = await resolveAgentRelPath(ctx, callPath)
      }

      const studyBlock = studyMutatingToolBlockReason(callPath, ctx.userTask ?? null)
      if (studyBlock) return notice(`[str_replace] ${studyBlock}`)

      const protectedNotice = februusSelfProtectionNotice(callPath, flat, 'str_replace')
      if (protectedNotice) return notice(protectedNotice)

      const abs = resolveEditPath(callPath, ctx.projectRoot, ctx.tabs, flat) ?? callPath
      const tab = ctx.tabs.find((t) => t.path === abs)
      let current: string | null = null
      if (tab) current = tab.content
      else {
        const r = await window.februus.readFile(abs)
        current = r.ok ? r.content ?? null : null
      }
      if (current === null) {
        return notice(
          `[str_replace ${callPath}] ОШИБКА: файл не найден. Сначала создай его через write_file ` +
          `или проверь путь через list_files.`,
        )
      }

      const planRunNew =
        isTasksMdPath(callPath) && looksLikeSinglePlanRunStep(ctx.userTask ?? '')
          ? normalizePlanRunCheckboxNew(call.new, ctx.userTask)
          : call.new

      if (isTasksMdPath(callPath) && current.trim().length >= 80) {
        const planRunBlock = planRunTasksMdStrReplaceBlockReason(
          callPath,
          ctx.userTask ?? null,
          call.taskId,
          planRunNew,
          current,
          planRunHasStepArtifact(ctx.changedFiles),
        )
        if (planRunBlock) return notice(planRunBlock)

        const checkboxEdit = looksLikeTasksMdCheckboxEdit(call.old, planRunNew, call.taskId)
        if (!checkboxEdit && (call.old.length > 80 || call.new.split('\n').length > 2)) {
          const block = tasksMdRewriteBlockReason(callPath, {
            tasksOnDisk: true,
            sessionHasPlan: true,
            planFirst: false,
            existingContent: current,
            userText: ctx.userTask ?? null,
          })
          if (block) return notice(block)
        }
      }

      if (
        isTasksMdPath(callPath) &&
        looksLikeTasksMdCheckboxEdit(call.old, planRunNew, call.taskId)
      ) {
        const patch = replaceTasksMdCheckboxResult(current, {
          old: call.old,
          new: planRunNew,
          taskId: call.taskId,
        })
        if (patch.ok) {
          const stepId = call.taskId ?? parsePlanRunStepId(ctx.userTask ?? '')
          if (!patch.changed) {
            const msg =
              patch.status === 'done'
                ? `[str_replace ${callPath}] Шаг #${stepId ?? '?'} УЖЕ [x]. Изменений нет. ` +
                  `Следующий tool: finish_task с кратким резюме. Не повторяй str_replace/read_file tasks.md.`
                : `[str_replace ${callPath}] Чекбокс уже в нужном состоянии ([${patch.status}]). ` +
                  `Продолжай исходники или finish_task.`
            return {
              step: { kind: 'edit', path: callPath, before: current, after: current, status: 'pending' },
              observation: msg,
              needsConfirmation: false,
            }
          }
          const after = patch.content
          const lines = after.split('\n').length
          const doneHint =
            stepId != null && looksLikeSinglePlanRunStep(ctx.userTask ?? '')
              ? ` Шаг #${stepId} → [x]. Следующий tool: finish_task.`
              : ''
          return {
            step: { kind: 'edit', path: callPath, before: current, after, status: 'pending' },
            observation: `[str_replace ${callPath}] чекбокс задачи обновлён (${lines} строк).${doneHint}`,
            needsConfirmation: true,
            snapshot: { path: abs, before: current },
          }
        }
        return notice(
          `[str_replace ${callPath}] ОШИБКА: строка задачи не найдена. ` +
          (parsePlanRunStepId(ctx.userTask ?? '') != null
            ? `НЕ read_file. str_replace task_id=${parsePlanRunStepId(ctx.userTask ?? '')} new="[x]" — ` +
              `номер из промпта «Выполни шаг #…».`
            : `str_replace task_id=<N> new="[x]" — без read_file если план в контексте.`),
        )
      }

      if (isTasksMdPath(callPath) && looksLikeSinglePlanRunStep(ctx.userTask ?? '')) {
        return notice(
          `[str_replace ${callPath}] Plan Run: только str_replace task_id=<N> new="[x]" для чекбокса. ` +
          `Не редактируй текст плана.`,
        )
      }

      if (!call.old.trim()) {
        return notice(
          '[str_replace] Ошибка: old_string пустой. Укажи точный фрагмент текста, ' +
          'который надо заменить (он должен встречаться в файле ровно один раз).',
        )
      }

      const occurrences = current.split(call.old).length - 1
      if (occurrences === 0) {
        return notice(
          `[str_replace ${callPath}] ОШИБКА: old_string не найден в файле. ` +
          `Прочитай файл (read_file) и скопируй точный фрагмент (включая отступы).`,
        )
      }
      if (occurrences > 1) {
        return notice(
          `[str_replace ${callPath}] ОШИБКА: old_string встречается ${occurrences} раз — ` +
          `он должен быть уникальным. Добавь больше контекста вокруг фрагмента.`,
        )
      }

      const after = current.replace(call.old, call.new)
      const lines = after.split('\n').length
      return {
        step: { kind: 'edit', path: callPath, before: current, after, status: 'pending' },
        observation: `[str_replace ${callPath}] фрагмент заменён (${lines} строк в файле).`,
        needsConfirmation: true,
        snapshot: { path: abs, before: current },
      }
    }

    case 'edit':
    case 'create': {
      if (!call.path || !call.path.trim()) {
        return notice(`[${call.kind}] Ошибка: путь не указан. Укажите path: "src/file.ts".`)
      }
      const flat = flattenTreePaths(ctx.tree)

      // Normalize path: strip absolute prefix if it starts with projectRoot,
      // or reject if it's an absolute path pointing outside the project.
      let callPath = call.path
      if (ctx.projectRoot) {
        const normRoot = ctx.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
        const normCall = callPath.replace(/\\/g, '/')
        // If model gave an absolute path that starts with projectRoot, strip it.
        if (normCall.startsWith(normRoot + '/')) {
          callPath = normCall.slice(normRoot.length + 1)
        } else if (/^[a-zA-Z]:[\\/]/.test(callPath) || callPath.startsWith('/')) {
          // Absolute path outside project — reject.
          return notice(
            `[${call.kind}] Ошибка: путь "${callPath}" является абсолютным и находится вне проекта. ` +
            `Используйте относительный путь от корня проекта, например "index.html" или "web/index.html".`,
          )
        }
        callPath = await resolveAgentRelPath(ctx, callPath)
      }

      const studyWriteBlock = studyMutatingToolBlockReason(callPath, ctx.userTask ?? null)
      if (studyWriteBlock) return notice(`[${call.kind}] ${studyWriteBlock}`)

      if (isTasksMdPath(callPath) && ctx.projectRoot) {
        const planWriteBlock = planRunTasksMdWriteBlockReason(callPath, ctx.userTask ?? null)
        if (planWriteBlock) return notice(planWriteBlock)

        const absCheck = resolveEditPath(callPath, ctx.projectRoot, ctx.tabs, flat) ?? callPath
        const tabCheck = ctx.tabs.find((t) => t.path === absCheck)
        let existingTasks: string | null = null
        if (tabCheck) existingTasks = tabCheck.content
        else {
          const rr = await window.februus.readFile(absCheck)
          existingTasks = rr.ok ? rr.content ?? null : null
        }
        const block = tasksMdRewriteBlockReason(callPath, {
          tasksOnDisk: !!existingTasks?.trim(),
          sessionHasPlan: true,
          planFirst: false,
          existingContent: existingTasks,
          userText: ctx.userTask ?? null,
        })
        if (block) return notice(block)
      }

      {
        const protectedNotice = februusSelfProtectionNotice(callPath, flat, call.kind)
        if (protectedNotice) return notice(protectedNotice)
      }

      // Reject binary file extensions — model cannot create images/fonts/etc.
      const BINARY_EXTS = /\.(png|jpg|jpeg|gif|webp|svg|ico|bmp|woff|woff2|ttf|eot|pdf|zip|mp3|mp4)$/i
      if (BINARY_EXTS.test(callPath)) {
        return notice(
          `[${call.kind}] Ошибка: нельзя создать бинарный файл "${callPath}" через текстовый инструмент. ` +
          `Для изображений используй emoji или CSS-иконки вместо <img>. ` +
          `Например: <div class="icon">🔧</div> или font-awesome иконки через CDN.`,
        )
      }

      // Reject paths that look like directories (no extension, no slash).
      // e.g. model wrote <create path="web"> instead of <create path="web/index.html">
      const hasExtension = /\.[a-z0-9]{1,8}$/i.test(callPath)
      const hasSlash = callPath.includes('/') || callPath.includes('\\')
      if (!hasExtension && !hasSlash && call.content.trim().length === 0) {
        return notice(
          `[${call.kind}] Ошибка: путь "${callPath}" не содержит расширения файла. ` +
          `Укажите полный путь с именем файла, например "web/index.html".`,
        )
      }

      // Warn if content is empty for create — model likely forgot to include it.
      if (call.kind === 'create' && call.content.trim().length === 0) {
        return notice(
          `[create] Ошибка: содержимое файла "${callPath}" пустое. ` +
          `Используй <create path="${callPath}">ПОЛНОЕ содержимое файла здесь</create> — ` +
          `вставь весь HTML/CSS/JS код внутрь тега.`,
        )
      }

      // Detect "description instead of code" — common with weak models that
      // write "navbar, hero, footer" instead of actual HTML inside <create>.
      // Only check files that should contain code, not .md/.txt.
      const isCodeFile = /\.(html|htm|css|js|jsx|ts|tsx|vue|svelte|json|xml|yaml|yml|py|rb|go|rs|java|c|cpp|cs|php|sh|sql)$/i.test(callPath)
      if (call.kind === 'create' && isCodeFile && looksLikeDescription(call.content, callPath)) {
        return notice(
          `[${call.kind}] Ошибка: внутри тега <${call.kind}> должен быть РАБОЧИЙ КОД файла "${callPath}", ` +
          `а не описание структуры или markdown-список. ` +
          `Перепиши тег: внутри положи полный готовый ${getExpectedFormat(callPath)} код.`,
        )
      }

      let fileContent = call.content
      if (/package\.json$/i.test(callPath.replace(/\\/g, '/'))) {
        const pkgCheck = validatePackageJsonContent(fileContent)
        if (!pkgCheck.ok) {
          return notice(
            `[${call.kind} package.json] ОШИБКА: ${pkgCheck.error}`,
          )
        }
        fileContent = pkgCheck.formatted
      }

      const abs = resolveEditPath(callPath, ctx.projectRoot, ctx.tabs, flat) ?? callPath
      // Snapshot
      let before: string | null = null
      const tab = ctx.tabs.find((t) => t.path === abs)
      if (tab) before = tab.originalContent ?? tab.content
      else {
        const r = await window.februus.readFile(abs)
        before = r.ok ? r.content ?? '' : null
      }
      const status: 'pending' = 'pending'
      const step: AgentStep =
        call.kind === 'edit'
          ? { kind: 'edit', path: callPath, before, after: fileContent, status }
          : { kind: 'create', path: callPath, content: fileContent, status }
      const lines = fileContent.split('\n').length
      const verb = call.kind === 'create' ? 'создан' : 'изменён'
      return {
        step,
        observation: `[${call.kind} ${callPath}] файл ${verb} (${lines} строк).`,
        needsConfirmation: true,
        snapshot: { path: abs, before },
      }
    }

    case 'delete': {
      const flat = flattenTreePaths(ctx.tree)

      // Same path normalization as edit/create.
      let callPath = call.path
      if (ctx.projectRoot) {
        const normRoot = ctx.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
        const normCall = callPath.replace(/\\/g, '/')
        if (normCall.startsWith(normRoot + '/')) {
          callPath = normCall.slice(normRoot.length + 1)
        } else if (/^[a-zA-Z]:[\\/]/.test(callPath) || callPath.startsWith('/')) {
          return notice(
            `[delete] Ошибка: путь "${callPath}" является абсолютным. ` +
            `Используйте относительный путь от корня проекта.`,
          )
        }
      }

      const studyDelBlock = studyMutatingToolBlockReason(callPath, ctx.userTask ?? null)
      if (studyDelBlock) return notice(`[delete] ${studyDelBlock}`)

      const abs = resolveEditPath(callPath, ctx.projectRoot, ctx.tabs, flat) ?? callPath
      let before: string | null = null
      const r = await window.februus.readFile(abs)
      if (r.ok && r.content !== undefined) before = r.content
      else {
        // File doesn't exist — no point asking for confirmation to delete nothing.
        return notice(
          `[delete ${callPath}] Файл не существует. Не нужно его удалять. ` +
          `Используй <list/> чтобы посмотреть существующие файлы или <finish> если задача готова.`,
        )
      }
      return {
        step: { kind: 'delete', path: callPath, before, status: 'pending' },
        observation: `[delete ${callPath}] предложено на подтверждение пользователя.`,
        needsConfirmation: true,
        snapshot: { path: abs, before },
      }
    }

    case 'note': {
      return {
        step: { kind: 'note', text: call.text },
        // Note is visible to user but also fed back to model so it knows it was recorded.
        observation: call.text ? `[note] ${call.text}` : '',
        needsConfirmation: false,
      }
    }

    case 'finish': {
      // Normalize trivial "done" responses to a friendly Russian summary.
      const trivial = /^(done|ok|ready|готово|готов|completed?|finish(ed)?)\.?$/i
      const txt = call.text?.trim() ?? ''
      const friendly = !txt || trivial.test(txt) ? '✓ Готово' : `✓ ${txt}`
      return {
        step: { kind: 'note', text: friendly },
        observation: '__FINISH__',
        needsConfirmation: false,
      }
    }

    case 'plan_exit': {
      return {
        step: { kind: 'note', text: '📋 План завершён. Переключение на Build...' },
        observation: '__PLAN_EXIT__',
        needsConfirmation: false,
      }
    }

    // ──────────────────────────────────────────────────────────────────
    // v0.9 — Memory + Skills + Self-Learning (additive, REQ 21).
    // ──────────────────────────────────────────────────────────────────

    case 'memory_save': {
      // REQ 5.7: confirmation не требуется (low-risk, reversible через
      // ручное редактирование `.februus/memory/*.md`).
      if (!ctx.projectRoot) {
        return notice('[memory_save] Ошибка: проект не открыт.')
      }
      const result = await memorySave(ctx.projectRoot, call.key, call.content)
      const file = fileForMemoryKey(call.key)
      const step: AgentStep = {
        kind: 'memory_save',
        key: call.key,
        file,
        status: result.ok ? 'done' : 'error',
        error: result.ok ? undefined : result.observation,
      }
      return {
        step,
        observation: result.observation,
        needsConfirmation: false,
      }
    }

    case 'memory_recall': {
      // REQ 6.5: confirmation не требуется.
      if (!ctx.projectRoot) {
        return notice('[memory_recall] Ошибка: проект не открыт.')
      }
      const result = await memoryRecall(ctx.projectRoot, call.key)
      const found =
        result.ok && !result.observation.endsWith('нет такой записи')
      return {
        step: { kind: 'memory_recall', key: call.key, found },
        observation: result.observation,
        needsConfirmation: false,
      }
    }

    case 'skill_save': {
      // REQ 12.4: requires user confirmation. Перед confirmation —
      // sandbox + duplicate check, чтобы заведомо непригодные операции
      // не доходили до UI-карточки.
      if (!ctx.projectRoot) {
        return notice('[skill_save] Ошибка: проект не открыт.')
      }
      // REQ 12.7: sandbox violation (validated через listSkills, который
      // делает skillsRootFor → assertInsideRoot). Для skill_save нужно
      // дополнительно проверить ref до записи — это произойдёт в
      // accept-handler через writeSkill.
      const meta: SkillFrontmatter = {
        name: call.name,
        category: call.category,
        tags: call.tags,
        description: call.description,
        when: [],
      }
      // REQ 12.8: проверить дубликат имени до показа карточки.
      let existingRefs: SkillFileRef[]
      try {
        existingRefs = await listSkills(ctx.projectRoot)
      } catch (e) {
        if (e instanceof PathSandboxError) {
          return notice('[skill_save] Ошибка: путь вне проекта')
        }
        const msg = e instanceof Error ? e.message : String(e)
        return notice(`[skill_save] Ошибка чтения списка skills: ${msg}`)
      }
      const dup = existingRefs.find(
        (r) => r.category === call.category && r.name === call.name,
      )
      if (dup) {
        return {
          step: {
            kind: 'skill_save',
            meta,
            preview: call.body,
            status: 'error',
            error: `skill ${call.category}/${call.name} уже существует`,
          },
          observation: `[skill_save] Ошибка: skill ${call.category}/${call.name} уже существует, используй <skill_update>`,
          needsConfirmation: false,
        }
      }
      // REQ 12.4: pending — UI покажет confirmation card.
      const step: AgentStep = {
        kind: 'skill_save',
        meta,
        preview: call.body,
        status: 'pending',
      }
      return {
        step,
        observation: `[skill_save ${call.category}/${call.name}] предложено пользователю на подтверждение.`,
        needsConfirmation: true,
      }
    }

    case 'skill_update': {
      if (!ctx.projectRoot) {
        return notice('[skill_update] Ошибка: проект не открыт.')
      }
      // REQ 13.5: skill должен существовать.
      let existingRefs: SkillFileRef[]
      try {
        existingRefs = await listSkills(ctx.projectRoot)
      } catch (e) {
        if (e instanceof PathSandboxError) {
          return notice('[skill_update] Ошибка: путь вне проекта')
        }
        const msg = e instanceof Error ? e.message : String(e)
        return notice(`[skill_update] Ошибка чтения списка skills: ${msg}`)
      }
      const ref = existingRefs.find(
        (r) => r.category === call.category && r.name === call.name,
      )
      if (!ref) {
        return {
          step: {
            kind: 'skill_update',
            category: call.category,
            name: call.name,
            oldBody: '',
            newBody: call.body,
            status: 'error',
            error: `skill ${call.category}/${call.name} не найден`,
          },
          observation: `[skill_update] Ошибка: skill ${call.category}/${call.name} не найден, используй <skill_save>`,
          needsConfirmation: false,
        }
      }
      // REQ 13.2: сохранить frontmatter, заменить только body.
      let oldContent: string
      try {
        oldContent = await readSkill(ctx.projectRoot, ref)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        return notice(`[skill_update] Ошибка чтения skill: ${msg}`)
      }
      let oldSkill: { meta: SkillFrontmatter; body: string }
      try {
        oldSkill = parseSkill(oldContent)
      } catch (e) {
        const code = e instanceof SkillParseError ? e.code : 'unknown'
        return notice(`[skill_update] Ошибка парсинга skill: ${code}`)
      }
      const step: AgentStep = {
        kind: 'skill_update',
        category: call.category,
        name: call.name,
        oldBody: oldSkill.body,
        newBody: call.body,
        status: 'pending',
      }
      return {
        step,
        observation: `[skill_update ${call.category}/${call.name}] предложено пользователю на подтверждение.`,
        needsConfirmation: true,
      }
    }

    case 'skill_list': {
      // REQ 14.5: confirmation не требуется. REQ 14.2/14.3/14.4.
      if (!ctx.projectRoot) {
        return notice('[skill_list] Ошибка: проект не открыт.')
      }
      let refs: SkillFileRef[]
      try {
        refs = await listSkills(ctx.projectRoot)
      } catch (e) {
        if (e instanceof PathSandboxError) {
          return notice('[skill_list] Ошибка: путь вне проекта')
        }
        const msg = e instanceof Error ? e.message : String(e)
        return notice(`[skill_list] Ошибка чтения списка skills: ${msg}`)
      }
      // Read + parse каждого, чтобы достать description.
      const parsed: { category: string; name: string; description: string }[] = []
      for (const ref of refs) {
        try {
          const content = await readSkill(ctx.projectRoot, ref)
          const skill = parseSkill(content)
          if (call.category && skill.meta.category !== call.category) continue
          parsed.push({
            category: skill.meta.category,
            name: skill.meta.name,
            description: skill.meta.description,
          })
        } catch {
          // skip битые файлы — не блокируем list-операцию.
        }
      }
      // REQ 14.2: sorted by category asc → name asc.
      parsed.sort((a, b) => {
        if (a.category !== b.category) return a.category.localeCompare(b.category)
        return a.name.localeCompare(b.name)
      })
      const step: AgentStep = { kind: 'skill_list', items: parsed }
      // REQ 14.4: пустой список → специальное observation.
      const observation = parsed.length === 0
        ? '[skill_list] Skills не найдены'
        : `[skill_list]\n` +
          parsed.map((s) => `${s.category}/${s.name} — ${s.description}`).join('\n')
      return { step, observation, needsConfirmation: false }
    }

    case 'graph_query': {
      if (!ctx.projectRoot) return notice('[graph_query] Проект не открыт.')
      const graph = await loadProjectGraph(ctx.projectRoot)
      if (!graph) {
        return notice(
          '[graph_query] Граф знаний не найден. Запустите /understand или «Сканировать проект» в панели графа (Ctrl+Shift+G).',
        )
      }
      const observation = executeGraphQuery(graph, {
        action: call.action,
        query: call.query,
        node: call.node,
        from: call.from,
        to: call.to,
      })
      return {
        step: { kind: 'note', text: `graph_query:${call.action}` },
        observation,
        needsConfirmation: false,
      }
    }

    // v0.11 — Shell execution: регистрируем команду в main-процессе
    // через IPC term:request, получаем ID и decision. Для read-only
    // команд сразу подтверждаем (auto-approve), для остальных —
    // передаём UI для confirmation.
    case 'shell': {
      if (!ctx.projectRoot) return notice('[shell] Ошибка: проект не открыт.')
      if (!window.februus.term) return notice('[shell] Терминал недоступен.')
      const cmd = call.command.trim()
      if (!cmd) return notice('[shell] Ошибка: пустая команда.')
      const devBlock = devServerBlockReason(cmd, ctx.userTask ?? null)
      if (devBlock) {
        return {
          step: { kind: 'terminal', command: cmd, status: 'blocked' },
          observation: `[shell] ЗАБЛОКИРОВАНО: ${devBlock}`,
          needsConfirmation: false,
        }
      }
      const result = await window.februus.term.request(
        cmd,
        buildTermRequestOpts({ cwd: ctx.projectRoot }, cmd),
      )
      if (!result.ok) {
        if ('blocked' in result && result.blocked) {
          return {
            step: { kind: 'terminal', command: cmd, status: 'blocked', decision: result.decision },
            observation: `[shell] ЗАБЛОКИРОВАНО: ${result.error}`,
            needsConfirmation: false,
          }
        }
        return notice(`[shell] Ошибка: ${result.error}`)
      }

      if (shouldAutoRunShell(result.decision)) {
        const run = await confirmAndRunShell(result.id, cmd, 60_000, ctx.abortSignal)
        if (!run.ok) return notice(`[shell] Ошибка запуска: ${run.error}`)
        const entry = run.entry
        return {
          step: {
            kind: 'terminal',
            command: cmd,
            id: result.id,
            status: entry.status as 'done' | 'error' | 'timeout' | 'user_cancelled',
            output: entry.output,
            exitCode: entry.exitCode,
            decision: result.decision,
            resultMessage: entry.resultMessage,
          },
          observation: formatShellObservation(cmd, entry),
          needsConfirmation: false,
        }
      }
      return {
        step: { kind: 'terminal', command: cmd, id: result.id, status: 'awaiting_confirmation', decision: result.decision },
        observation: `[shell] Команда зарегистрирована. Ожидает подтверждения: ${cmd}`,
        needsConfirmation: true,
        confirmationPayload: { toolId: 'shell', id: result.id, cmd, decision: result.decision },
      }
    }

    case 'open_url': {
      const normalized = normalizeOpenUrl(call.url)
      if (!normalized) {
        return {
          step: { kind: 'open_url', url: call.url, status: 'error', error: 'invalid url' },
          observation: `[open_url] ОШИБКА: недопустимый URL «${call.url}». Только http/https (например http://localhost:5173).`,
          needsConfirmation: false,
        }
      }
      const urlBlock = devServerOpenUrlBlockReason(normalized, ctx.userTask ?? null)
      if (urlBlock) {
        return {
          step: { kind: 'open_url', url: normalized, status: 'blocked' },
          observation: `[open_url] ЗАБЛОКИРОВАНО: ${urlBlock}`,
          needsConfirmation: false,
        }
      }
      const opened = await openUrlInBrowser(normalized)
      if (opened.skipped) {
        return {
          step: { kind: 'open_url', url: normalized, status: 'done' },
          observation: `[open_url] Уже открывалось недавно (пропуск): ${normalized}`,
          needsConfirmation: false,
        }
      }
      if (!opened.ok) {
        return {
          step: { kind: 'open_url', url: normalized, status: 'error', error: opened.error },
          observation: `[open_url] ОШИБКА: ${opened.error ?? 'не удалось открыть браузер'}`,
          needsConfirmation: false,
        }
      }
      return {
        step: { kind: 'open_url', url: normalized, status: 'done' },
        observation: `[open_url] ✓ Открыто в браузере: ${normalized}`,
        needsConfirmation: false,
      }
    }
  }
  return notice('[unknown tool] неизвестный инструмент')
}

/** Extract serializable args from a ToolCall for plugin hooks. */
function extractToolArgs(call: ToolCall): Record<string, unknown> {
  const { kind, ...rest } = call as Record<string, unknown>
  return { ...rest, kind }
}

function notice(text: string): ToolExecution {
  return {
    step: { kind: 'note', text },
    observation: text,
    needsConfirmation: false,
  }
}

/**
 * Determine which Memory_File a given memory key belongs to (for v0.9 step
 * record only — actual file routing happens inside `memorySave`/`memoryRecall`
 * via the same convention).
 *
 * Routing — REQ 5.2–5.4: `user.*` → `user.md`, `project.*` → `project.md`,
 * everything else (`notes.*` and bare keys without a dot) → `notes.md`.
 */
function fileForMemoryKey(key: string): import('./lib/memory/memorySection').MemoryFile {
  const head = key.split('.', 1)[0]
  if (head === 'user') return 'user'
  if (head === 'project') return 'project'
  return 'notes'
}

function formatListObservation(
  total: number,
  sample: string[],
  opts?: { dirs?: string[]; sub?: string; excludedNoise?: number },
): string {
  if (total === 0) {
    if (opts?.excludedNoise && opts.excludedNoise > 0) {
      return `[list] видимых файлов: 0 (скрыто ${opts.excludedNoise} служебных — подпапка .februus создана, проект работает). Начинай write_file — исходники проекта.`
    }
    return opts?.sub
      ? `[list ${opts.sub}] папка пуста или не существует.`
      : '[list] проект пуст (или только служебные папки — попробуй find_files).'
  }
  const shown = sample.slice(0, 30)
  const lines: string[] = []
  if (opts?.sub) lines.push(`[list ${opts.sub}] файлов: ${total}.`)
  else lines.push(`[list] файлов проекта: ${total}.`)
  if (opts?.excludedNoise && opts.excludedNoise > 0) {
    lines.push(
      `[скрыто ${opts.excludedNoise} служебных: .februus, node_modules, dist, … — list_files path=".februus" чтобы открыть]`,
    )
  }
  if (opts?.dirs?.length) {
    lines.push(`[папки верхнего уровня] ${opts.dirs.join(', ')}`)
  }
  lines.push(shown.join('\n'))
  if (shown.length < sample.length) {
    lines.push(`[...показаны первые ${shown.length} из ${sample.length}]`)
  } else if (sample.length < total) {
    lines.push(`[...показаны первые ${sample.length} из ${total}]`)
  }
  return lines.join('\n')
}

function formatFindFilesObservation(
  pattern: string,
  glob: string | undefined,
  matches: string[],
): string {
  const globNote = glob ? ` glob="${glob}"` : ''
  if (matches.length === 0) {
    return `[find_files "${pattern}"${globNote}] файлов не найдено. Попробуй list_files path="папка" или другой pattern (*.py, output/*.json).`
  }
  return `[find_files "${pattern}"${globNote}] найдено ${matches.length}:\n${matches.join('\n')}`
}

function formatSearchObservation(
  query: string,
  glob: string | undefined,
  results: { path: string; line: number; preview: string }[],
): string {
  const globNote = glob ? ` glob="${glob}"` : ''
  if (results.length === 0) {
    return `[search "${query}"${globNote}] совпадений не найдено.`
  }
  const lines = results.map((r) => `${r.path}:${r.line}: ${r.preview}`)
  return `[search "${query}"${globNote}] найдено ${results.length}:\n${lines.join('\n')}`
}

function formatReadObservation(path: string, content: string): string {
  return `[read ${path}]\n${content}`
}

/**
 * Heuristic: does this content look like a markdown description / plan
 * rather than actual code? Used to catch weak models that write
 * "navbar, hero, footer" inside <create path="index.html">.
 */
function looksLikeDescription(content: string, path: string): boolean {
  const trimmed = content.trim()
  if (trimmed.length < 30) return false // too short to judge

  const lower = trimmed.toLowerCase()
  const ext = (path.split('.').pop() ?? '').toLowerCase()

  // Has actual code markers? Then it's not description.
  const codeMarkers: Record<string, RegExp> = {
    html: /<!doctype|<html|<head|<body|<div|<section|<header|<nav/i,
    htm: /<!doctype|<html|<head|<body|<div|<section|<header|<nav/i,
    css: /\{[^}]*[:;][^}]*\}|@media|@import|@keyframes/,
    js: /\bfunction\b|\bconst\b|\blet\b|\bvar\b|=>|\bclass\b|\bif\s*\(|\bfor\s*\(|console\./,
    jsx: /\bfunction\b|\bconst\b|=>|return\s*\(|<\w+/,
    ts: /\bfunction\b|\bconst\b|\blet\b|=>|\binterface\b|\btype\b|\bclass\b/,
    tsx: /\bfunction\b|\bconst\b|=>|\binterface\b|<\w+/,
    json: /^\s*[{[]/,
    py: /\bdef\s+\w+|\bimport\s+\w+|\bclass\s+\w+|\bif\s+|\bfor\s+/,
  }
  const re = codeMarkers[ext]
  if (re && re.test(trimmed)) return false

  // No code markers found. Check if it's mostly markdown structure.
  const mdHeaders = (trimmed.match(/^#{1,6}\s+/gm) ?? []).length
  const mdBullets = (trimmed.match(/^[\s]*[-*]\s+/gm) ?? []).length
  const totalLines = trimmed.split('\n').length
  const mdRatio = (mdHeaders + mdBullets) / Math.max(1, totalLines)

  // High markdown ratio AND no code markers → likely a description.
  if (mdRatio > 0.3) return true

  // Also catch: content is mostly Russian/English plain words without code syntax.
  const codeChars = (trimmed.match(/[<>{}();=]/g) ?? []).length
  const ratio = codeChars / trimmed.length
  if (ratio < 0.01 && totalLines > 3) return true

  return false
}

function getExpectedFormat(path: string): string {
  const ext = (path.split('.').pop() ?? '').toLowerCase()
  const map: Record<string, string> = {
    html: 'HTML', htm: 'HTML',
    css: 'CSS',
    js: 'JavaScript', jsx: 'JSX',
    ts: 'TypeScript', tsx: 'TSX',
    json: 'JSON',
    py: 'Python',
    md: 'Markdown',
  }
  return map[ext] ?? 'код'
}
