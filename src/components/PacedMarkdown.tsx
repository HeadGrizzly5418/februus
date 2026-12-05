import { memo, useEffect, useRef, useState } from 'react'
import { Markdown } from './Markdown'
import type { AgentMode } from '../types'

const PACE_MS = 24
const SNAP_RE = /[\s.,!?;:)\]]/

function step(size: number): number {
  if (size <= 12) return 2
  if (size <= 48) return 4
  if (size <= 96) return 8
  return Math.min(24, Math.ceil(size / 8))
}

function nextBoundary(text: string, start: number): number {
  const end = Math.min(text.length, start + step(text.length - start))
  const max = Math.min(text.length, end + 8)
  for (let i = end; i < max; i++) {
    if (SNAP_RE.test(text[i] ?? '')) return i + 1
  }
  return end
}

interface PacedMarkdownProps {
  content: string
  streaming: boolean
  messageId?: string
  conversationId?: string
  mode?: AgentMode
}

export const PacedMarkdown = memo(function PacedMarkdown({
  content,
  streaming,
  messageId,
  conversationId,
  mode,
}: PacedMarkdownProps) {
  const [shown, setShown] = useState(content)
  const shownRef = useRef(content)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clear = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const tick = () => {
    timerRef.current = null
    if (!streaming) {
      shownRef.current = content
      setShown(content)
      return
    }
    if (!content.startsWith(shownRef.current) || content.length <= shownRef.current.length) {
      shownRef.current = content
      setShown(content)
      return
    }
    const end = nextBoundary(content, shownRef.current.length)
    const next = content.slice(0, end)
    shownRef.current = next
    setShown(next)
    if (end < content.length) {
      timerRef.current = setTimeout(tick, PACE_MS)
    }
  }

  useEffect(() => {
    if (!streaming) {
      clear()
      shownRef.current = content
      setShown(content)
      return
    }
    if (!content.startsWith(shownRef.current) || content.length < shownRef.current.length) {
      clear()
      shownRef.current = content
      setShown(content)
      return
    }
    if (content.length === shownRef.current.length || timerRef.current !== null) return
    timerRef.current = setTimeout(tick, PACE_MS)

    return () => clear()
  }, [content, streaming])

  if (!shown) return null

  return (
    <Markdown
      content={shown}
      messageId={messageId}
      conversationId={conversationId}
      streaming={streaming}
      mode={mode}
    />
  )
})
