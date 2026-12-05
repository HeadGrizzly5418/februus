/**
 * Короткие звуки уведомлений (Web Audio — без mp3 в бандле).
 */

async function createCtx(): Promise<AudioContext | null> {
  try {
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    const ctx = new Ctor()
    if (ctx.state === 'suspended') await ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function scheduleClose(ctx: AudioContext, ms: number): void {
  window.setTimeout(() => {
    void ctx.close().catch(() => {})
  }, ms)
}

/** Два мягких «поп» в духе старого VK (новое сообщение). */
export async function playVkMessageChime(): Promise<void> {
  const ctx = await createCtx()
  if (!ctx) return

  const now = ctx.currentTime
  const notes: Array<{ f: number; t: number; dur: number; peak: number }> = [
    { f: 1174.66, t: 0, dur: 0.085, peak: 0.2 },
    { f: 880, t: 0.1, dur: 0.13, peak: 0.14 },
  ]

  for (const { f, t, dur, peak } of notes) {
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(f, now + t)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now + t)
    gain.gain.exponentialRampToValueAtTime(peak, now + t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + dur)

    osc.connect(gain).connect(ctx.destination)
    osc.start(now + t)
    osc.stop(now + t + dur + 0.02)
  }

  scheduleClose(ctx, 450)
}

/** Мягкий двухтональный chime для break reminder. */
export async function playBreakChime(): Promise<void> {
  const ctx = await createCtx()
  if (!ctx) return

  const now = ctx.currentTime
  ;[523.25, 659.25].forEach((f, i) => {
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = f
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now + i * 0.18)
    g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.18 + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.7)
    osc.connect(g).connect(ctx.destination)
    osc.start(now + i * 0.18)
    osc.stop(now + i * 0.18 + 0.75)
  })

  scheduleClose(ctx, 1200)
}
