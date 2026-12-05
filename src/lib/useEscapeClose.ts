import { useEffect } from 'react'

/**
 * useEscapeClose — закрывает модалку на Escape.
 *
 * Слушает `keydown` на window. Срабатывает только когда `open === true`,
 * чтобы избежать гонок между несколькими открытыми модалками. Не вмешивается
 * в обработку Escape внутри textarea/input — пользователь часто использует
 * Escape для очистки автокомплита, и модалку при этом закрывать не нужно.
 *
 * Использование:
 *   useEscapeClose(open, onClose)
 */
export function useEscapeClose(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      const tgt = e.target as HTMLElement | null
      // Не вмешиваемся в Escape внутри полей ввода (autocomplete и т.п.).
      if (
        tgt &&
        (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)
      ) {
        return
      }
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
}
