/**
 * Текст политики использования, конфиденциальности и отказа от ответственности.
 */

import { APP_VERSION } from '../version'
import { FEBRUUS_APP_NAME, FEBRUUS_DEVELOPER_FULL } from './februusIdentity'

export interface LegalPolicySection {
  title: string
  paragraphs: string[]
  bullets?: string[]
}

export type LegalPolicyLocale = 'ru' | 'en'

export function getLegalPolicySections(locale: LegalPolicyLocale): LegalPolicySection[] {
  if (locale === 'en') return EN_SECTIONS
  return RU_SECTIONS
}

const RU_SECTIONS: LegalPolicySection[] = [
  {
    title: '1. О программе',
    paragraphs: [
      `${FEBRUUS_APP_NAME} v${APP_VERSION} — десктопная AI-IDE с агентами для разработки, анализа кода и исследовательских задач в области информационной безопасности.`,
      `Автор и разработчик: ${FEBRUUS_DEVELOPER_FULL}. Программа распространяется «как есть» (as is) без каких-либо гарантий пригодности для конкретной цели.`,
    ],
  },
  {
    title: '2. Исследовательский характер',
    paragraphs: [
      'Программное обеспечение создано исключительно в исследовательских, образовательных и экспериментальных целях — для изучения возможностей AI-агентов, автоматизации разработки и методологий тестирования безопасности в контролируемой среде.',
      'Februus не является коммерческим продуктом для проведения несанкционированных атак, не предназначен для использования в качестве «хакерского инструмента» и не поощряет противоправную деятельность.',
    ],
  },
  {
    title: '3. Статус пользователя',
    paragraphs: [
      'Устанавливая и используя Februus, вы заявляете и подтверждаете, что:',
    ],
    bullets: [
      'вы являетесь добровольным тестировщиком / исследователем, а не представителем стороны, намеренной совершить противоправные действия;',
      'обладаете необходимыми знаниями и правом использовать подобные инструменты в вашей юрисдикции;',
      'понимаете, что любые действия с использованием программы выполняются от вашего имени и под вашу ответственность;',
      'будете применять функции Pentest Lab, терминал и агентские инструменты только в отношении систем, на тестирование которых у вас есть явное письменное разрешение владельца.',
    ],
  },
  {
    title: '4. Отказ от ответственности разработчика',
    paragraphs: [
      `Разработчик (${FEBRUUS_DEVELOPER_FULL}) не несёт ответственности за любые прямые, косвенные, случайные или последующие убытки, ущерб, правонарушения, нарушения законодательства, утечки данных или иные последствия, возникшие в результате установки, использования или невозможности использования Februus.`,
      'Разработчик не контролирует и не мониторит действия пользователей, не знает целей использования программы и не является стороной каких-либо операций, инициированных через агентов, терминал или Pentest Lab.',
      'Ответы AI-моделей могут быть неточными, неполными или опасными. Вы обязаны самостоятельно проверять рекомендации агента перед их применением.',
    ],
  },
  {
    title: '5. Pentest Lab и инструменты безопасности',
    paragraphs: [
      'Раздел Pentest Lab (beta) предоставляет доступ к каталогу инструментов offensive security. Его использование допустимо только для легитимного тестирования с разрешения владельца цели.',
      'Разработчик не несёт ответственности за установку сторонних утилит (nmap, nuclei, sqlmap, Docker-образы и т.д.), их лицензии, обновления и последствия их запуска.',
    ],
  },
  {
    title: '6. Конфиденциальность и данные',
    paragraphs: [
      'Februus — локальное приложение. API-ключи провайдеров, настройки, история чатов и файлы проекта хранятся на вашем устройстве (localStorage, userData, папка проекта).',
      'При использовании облачных LLM-провайдеров (OpenAI, Anthropic, OpenRouter и др.) фрагменты вашего кода и сообщений передаются на серверы выбранного провайдера согласно его политике. Разработчик Februus не получает и не хранит эти данные на своих серверах.',
      'Вы несёте ответственность за защиту своих ключей, паролей блокировки приложения и содержимого открытых проектов.',
    ],
  },
  {
    title: '7. Принятие условий',
    paragraphs: [
      'Без явного согласия с настоящим документом использование программы невозможно.',
      'Продолжая работу, вы подтверждаете, что прочитали и поняли все разделы, принимаете риски и освобождаете разработчика от претензий, связанных с вашими действиями при использовании Februus.',
    ],
  },
]

const EN_SECTIONS: LegalPolicySection[] = [
  {
    title: '1. About the software',
    paragraphs: [
      `${FEBRUUS_APP_NAME} v${APP_VERSION} is a desktop AI IDE with agents for development, code analysis, and research in information security.`,
      `Author and developer: ${FEBRUUS_DEVELOPER_FULL}. The software is provided "as is" without warranties of fitness for a particular purpose.`,
    ],
  },
  {
    title: '2. Research purpose',
    paragraphs: [
      'This software is created solely for research, educational, and experimental purposes — to study AI agents, development automation, and security testing methodologies in a controlled environment.',
      'Februus is not a commercial product for unauthorized attacks, is not designed as a "hacking tool", and does not encourage unlawful activity.',
    ],
  },
  {
    title: '3. User status',
    paragraphs: ['By installing and using Februus, you declare and confirm that:'],
    bullets: [
      'you are a voluntary tester / researcher, not a party intending to commit unlawful acts;',
      'you have the knowledge and legal right to use such tools in your jurisdiction;',
      'you understand that all actions using the program are performed in your name and under your responsibility;',
      'you will use Pentest Lab, the terminal, and agent tools only against systems you are explicitly authorized to test in writing.',
    ],
  },
  {
    title: '4. Developer disclaimer',
    paragraphs: [
      `The developer (${FEBRUUS_DEVELOPER_FULL}) is not liable for any direct, indirect, incidental, or consequential damages, losses, legal violations, data breaches, or other consequences arising from installing, using, or failing to use Februus.`,
      'The developer does not control or monitor user actions, does not know the purposes of use, and is not a party to any operations initiated through agents, the terminal, or Pentest Lab.',
      'AI model outputs may be inaccurate, incomplete, or dangerous. You must independently verify agent recommendations before applying them.',
    ],
  },
  {
    title: '5. Pentest Lab and security tools',
    paragraphs: [
      'Pentest Lab (beta) provides access to offensive security tools. It may only be used for legitimate testing with the target owner\'s permission.',
      'The developer is not responsible for installing third-party utilities (nmap, nuclei, sqlmap, Docker images, etc.), their licenses, updates, or consequences of running them.',
    ],
  },
  {
    title: '6. Privacy and data',
    paragraphs: [
      'Februus is a local application. Provider API keys, settings, chat history, and project files are stored on your device (localStorage, userData, project folder).',
      'When using cloud LLM providers (OpenAI, Anthropic, OpenRouter, etc.), portions of your code and messages are sent to the chosen provider per their policy. The Februus developer does not receive or store this data on their servers.',
      'You are responsible for protecting your keys, app lock password, and open project contents.',
    ],
  },
  {
    title: '7. Acceptance',
    paragraphs: [
      'You cannot use the program without explicitly agreeing to this document.',
      'By continuing, you confirm that you have read and understood all sections, accept the risks, and release the developer from claims related to your actions while using Februus.',
    ],
  },
]
