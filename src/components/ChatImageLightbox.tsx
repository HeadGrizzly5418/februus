import { useState, type MouseEvent } from 'react'
import { Copy, Check } from 'lucide-react'
import { tr } from '../lib/i18n'

export type ChatImageItem = { id: string; dataUrl: string; name?: string }

/** Копирует картинку в системный буфер — вставка Ctrl+V в чат Februus или другое приложение. */
export async function copyChatImage(image: ChatImageItem): Promise<boolean> {
  if (window.februus?.window?.copyImageToClipboard) {
    const res = await window.februus.window.copyImageToClipboard({ dataUrl: image.dataUrl })
    return res.ok
  }
  try {
    const res = await fetch(image.dataUrl)
    const blob = await res.blob()
    const type = blob.type?.startsWith('image/') ? blob.type : 'image/png'
    await navigator.clipboard.write([new ClipboardItem({ [type]: blob })])
    return true
  } catch {
    return false
  }
}

/** Открывает изображение в отдельном окне (Electron) или во вкладке браузера. */
export function openChatImage(image: ChatImageItem): void {
  if (window.februus?.window?.openImageViewer) {
    void window.februus.window.openImageViewer({
      dataUrl: image.dataUrl,
      name: image.name,
    })
    return
  }
  const w = window.open('', '_blank', 'noopener,noreferrer,width=960,height=720')
  if (!w) return
  const title = image.name || 'Image'
  w.document.title = title
  w.document.body.style.margin = '0'
  w.document.body.style.background = '#0f0f12'
  w.document.body.style.display = 'flex'
  w.document.body.style.alignItems = 'center'
  w.document.body.style.justifyContent = 'center'
  w.document.body.style.minHeight = '100vh'
  const img = w.document.createElement('img')
  img.src = image.dataUrl
  img.alt = title
  img.style.maxWidth = '100%'
  img.style.maxHeight = '100vh'
  img.style.objectFit = 'contain'
  w.document.body.appendChild(img)
}

export function ChatImageThumb({
  image,
  size = 'md',
  onOpen,
}: {
  image: ChatImageItem
  size?: 'sm' | 'md'
  onOpen?: (image: ChatImageItem) => void
}) {
  const [copied, setCopied] = useState(false)
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-16 h-16'

  async function handleCopy(e: MouseEvent) {
    e.stopPropagation()
    e.preventDefault()
    const ok = await copyChatImage(image)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className={`relative ${dim} shrink-0 group`}>
      <button
        type="button"
        onClick={() => (onOpen ? onOpen(image) : openChatImage(image))}
        className="w-full h-full rounded-md overflow-hidden border border-border-subtle cursor-zoom-in hover:border-accent/50 transition-colors"
        title={tr('Открыть в отдельном окне')}
      >
        <img
          src={image.dataUrl}
          alt={image.name || 'image'}
          className="object-cover w-full h-full"
          draggable={false}
        />
      </button>
      <button
        type="button"
        onClick={handleCopy}
        className="absolute bottom-0.5 right-0.5 p-0.5 rounded bg-black/75 text-white opacity-0 group-hover:opacity-100 hover:bg-black/90 transition-opacity z-10"
        title={tr('Копировать в буфер — вставить Ctrl+V')}
      >
        {copied ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
      </button>
    </div>
  )
}
