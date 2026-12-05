import { useStore } from '../store'

let timer: ReturnType<typeof setTimeout> | null = null

/** Обновить проводник после мутаций на диске (debounce для серии write). */
export function scheduleProjectTreeRefresh(delayMs = 120): void {
  const root = useStore.getState().project.root
  if (!root) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void useStore.getState().refreshTree()
  }, delayMs)
}

/** Немедленно обновить дерево (после seed/scaffold). */
export async function refreshProjectTreeNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  await useStore.getState().refreshTree()
}
