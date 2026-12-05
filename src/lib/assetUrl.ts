/**
 * `assetUrl(path)` — превращает абсолютный public-путь в правильный URL
 * для текущей среды.
 *
 * Зачем: в dev-режиме Vite корневой путь `/themes/foo.png` указывает на
 * `public/themes/foo.png` и работает. В production-сборке Electron
 * грузит HTML через `file:///<install_dir>/resources/app.asar/dist/index.html`,
 * и тот же `/themes/foo.png` резолвится в `file:///E:/themes/foo.png`
 * (от корня диска), где ничего нет.
 *
 * Решение — `import.meta.env.BASE_URL`. С `base: './'` в `vite.config.ts`
 * Vite подставляет туда правильный относительный префикс (`./`), и
 * `assetUrl('/themes/foo.png')` отдаёт:
 *   - dev:  `/themes/foo.png`
 *   - prod: `./themes/foo.png`
 *
 * Использование:
 *   `<img src={assetUrl('/themes/noh/mask-1.webp')} />`
 *   `backgroundImage: 'url(' + assetUrl('/themes/mb/samurai-3.png') + ')'`
 */
export function assetUrl(absolutePublicPath: string): string {
  // Защита от случайного двойного слеша. BASE_URL гарантировано
  // оканчивается слешем (Vite это обещает в документации).
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '/')
  const clean = absolutePublicPath.replace(/^\/+/, '')
  return base + clean
}
