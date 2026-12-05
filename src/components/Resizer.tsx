import { useEffect, useRef } from 'react'
import { cn } from '../utils'

/**
 * Vertical resizer. Mousemove события приходят с частотой ~120/sec; раньше
 * каждый из них синхронно тянул `setLeftWidth/setRightWidth` в zustand,
 * что триггерило persist (JSON.stringify всего state в localStorage) и
 * каскад ре-рендеров всех `useStore()`-подписчиков.
 *
 * v0.9.1: throttle через requestAnimationFrame — onResize вызывается не
 * чаще одного раза за кадр (~60 fps). Это убирает 90% работы при drag.
 */
export function Resizer({
  side,
  onResize,
}: {
  side: 'left' | 'right'
  onResize: (clientX: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const pendingXRef = useRef<number | null>(null)
  const rafIdRef = useRef<number | null>(null)

  useEffect(() => {
    function flush() {
      rafIdRef.current = null
      const x = pendingXRef.current
      pendingXRef.current = null
      if (x !== null && draggingRef.current) onResize(x)
    }
    function move(e: MouseEvent) {
      if (!draggingRef.current) return
      pendingXRef.current = e.clientX
      if (rafIdRef.current === null) {
        rafIdRef.current =
          typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(flush)
            : (setTimeout(flush, 16) as unknown as number)
      }
    }
    function up() {
      if (!draggingRef.current) return
      draggingRef.current = false
      // Финальный flush, чтобы зафиксировать последнюю позицию.
      if (pendingXRef.current !== null) {
        const x = pendingXRef.current
        pendingXRef.current = null
        if (rafIdRef.current !== null) {
          if (typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(rafIdRef.current)
          } else {
            clearTimeout(rafIdRef.current)
          }
          rafIdRef.current = null
        }
        onResize(x)
      }
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      if (rafIdRef.current !== null) {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(rafIdRef.current)
        } else {
          clearTimeout(rafIdRef.current)
        }
      }
    }
  }, [onResize])

  return (
    <div
      ref={ref}
      onMouseDown={() => {
        draggingRef.current = true
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
      }}
      className={cn(
        'relative w-px bg-border-subtle hover:bg-accent/60 cursor-col-resize',
        side === 'left' ? 'mr-0' : 'ml-0',
      )}
    >
      <div className="absolute inset-y-0 -left-1 -right-1" />
    </div>
  )
}
