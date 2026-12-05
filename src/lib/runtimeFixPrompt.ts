/** Focused instructions for «пофикси / ошибка запуска» — less exploration, more edits. */
export function buildRuntimeFixSnippet(userText: string): string {
  const t = userText.trim()
  if (!t) return ''
  return [
    '=== RUNTIME FIX (execute now) ===',
    'User reported a startup/runtime error OR asked to apply fixes already discussed in chat.',
    'Do NOT explore the whole repo. Do NOT list_files repeatedly. Do NOT search for februus/ unless path exists.',
    'Workflow (max 3 reads total, then MUST edit):',
    '1. read_file ONLY the files mentioned in the error (e.g. backend/wallet.py, frontend/package.json).',
    '2. str_replace or write_file the minimal fix.',
    '3. run_command smoke-check if relevant (python import, npm run build).',
    '4. finish_task with a short summary of what you fixed.',
    'If the fix is already applied (grep shows no bad import) — run_command verify → finish_task immediately.',
    'Never stop without finish_task when work is done.',
  ].join('\n')
}
