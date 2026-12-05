import { useState } from 'react'
import { Copy, Check, Cpu, ExternalLink } from 'lucide-react'

const RECOMMENDED = [
  {
    name: 'qwen2.5-coder:7b',
    description: 'Лучшее для кода. ~4.5 GB на диске',
    cmd: 'ollama pull qwen2.5-coder:7b',
  },
  {
    name: 'qwen2.5-coder:3b',
    description: 'Быстрая, для слабых GPU. ~2 GB',
    cmd: 'ollama pull qwen2.5-coder:3b',
  },
  {
    name: 'llama3.1:8b',
    description: 'Универсальная. ~4.7 GB',
    cmd: 'ollama pull llama3.1:8b',
  },
  {
    name: 'mistral:7b',
    description: 'Лёгкая и быстрая. ~4.1 GB',
    cmd: 'ollama pull mistral:7b',
  },
]

export function NoTextModelHelp() {
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2.5">
      <div className="flex items-start gap-2">
        <Cpu size={14} className="mt-0.5 text-amber-300 shrink-0" />
        <div className="text-[12px] text-fg leading-relaxed">
          <div className="font-medium text-amber-200/95 mb-0.5">
            Установлены только vision-модели
          </div>
          <div className="text-fg-muted">
            Они слишком тяжёлые для большинства GPU и не подходят для работы с кодом.
            Установите одну из текстовых — Februus подхватит её автоматически.
          </div>
        </div>
      </div>
      <div className="space-y-1.5">
        {RECOMMENDED.map((r) => (
          <Row key={r.name} {...r} />
        ))}
      </div>
      <a
        href="https://ollama.com/library"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-accent transition-colors"
      >
        Все модели в библиотеке Ollama <ExternalLink size={10} />
      </a>
    </div>
  )
}

function Row({ name, description, cmd }: { name: string; description: string; cmd: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-bg px-2.5 py-1.5">
      <div className="min-w-0">
        <div className="text-[12px] font-mono truncate text-fg">{name}</div>
        <div className="text-[10.5px] text-fg-muted truncate">{description}</div>
      </div>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd)
          } catch {
            try {
              const ta = document.createElement('textarea')
              ta.value = cmd
              ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
              document.body.appendChild(ta)
              ta.select()
              document.execCommand('copy')
              document.body.removeChild(ta)
            } catch { /* ignore */ }
          }
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
        className="inline-flex items-center gap-1 text-[10.5px] px-2 py-1 rounded bg-bg-elevated border border-border-subtle text-fg-muted hover:text-fg hover:border-accent/40 transition-colors shrink-0"
      >
        {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
        {copied ? 'Скопировано' : 'Копировать'}
      </button>
    </div>
  )
}
