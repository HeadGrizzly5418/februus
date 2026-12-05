/**
 * Отдельное окно справки Februus (`?guide=1`).
 * Полное руководство с категориями, навигацией и кнопками модулей.
 */

import { useMemo, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  GraduationCap,
  Minus,
  Play,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import { getGuideCategories, type GuideCategory, type GuideSection } from '../lib/guideContent'
import { requestTutorialModule } from '../lib/appTutorial'
import {
  consumeGuideInitialSection,
  readGuideLastSection,
  saveGuideLastSection,
} from '../lib/guideWindow'
import { useLanguage } from '../lib/i18n'
import { cn } from '../utils'

function resolveInitialSection(categories: GuideCategory[]) {
  const fromUrl = consumeGuideInitialSection()
  if (fromUrl) {
    const cat = categories.find((c) => c.id === fromUrl.catId)
    const section = cat?.sections.find((s) => s.id === fromUrl.sectionId)
    if (cat && section) return { catId: cat.id, sectionId: section.id }
  }
  const saved = readGuideLastSection()
  if (saved) {
    const cat = categories.find((c) => c.id === saved.catId)
    const section = cat?.sections.find((s) => s.id === saved.sectionId)
    if (cat && section) return { catId: cat.id, sectionId: section.id }
  }
  return {
    catId: categories[0]?.id ?? '',
    sectionId: categories[0]?.sections[0]?.id ?? '',
  }
}

export function GuideApp() {
  const [lang] = useLanguage()
  const categories = getGuideCategories(lang)
  const isMac = window.februus?.platform === 'darwin'

  const [initial] = useState(() => resolveInitialSection(categories))
  const [activeCatId, setActiveCatId] = useState(initial.catId)
  const [activeSectionId, setActiveSectionId] = useState(initial.sectionId)
  const [search, setSearch] = useState('')

  const activeCat = categories.find((c) => c.id === activeCatId) ?? categories[0]
  const activeSection =
    activeCat?.sections.find((s) => s.id === activeSectionId) ?? activeCat?.sections[0]

  const searchResults = useMemo(() => {
    if (!search.trim()) return null
    const q = search.toLowerCase()
    const hits: { cat: GuideCategory; section: GuideSection }[] = []
    for (const cat of categories) {
      for (const sec of cat.sections) {
        const hay = `${cat.title} ${sec.title} ${sec.summary} ${sec.body.join(' ')}`.toLowerCase()
        if (hay.includes(q)) hits.push({ cat, section: sec })
      }
    }
    return hits
  }, [search, categories])

  function selectSection(catId: string, sectionId: string) {
    setActiveCatId(catId)
    setActiveSectionId(sectionId)
    setSearch('')
    saveGuideLastSection(catId, sectionId)
  }

  async function handleStartModule() {
    if (!activeSection?.tourModule) return
    await requestTutorialModule(activeSection.tourModule)
    window.februus?.window?.close?.()
  }

  const ui = lang === 'en'
    ? {
        title: 'Februus Guide',
        subtitle: 'Complete user manual',
        search: 'Search…',
        tips: 'Tips',
        startModule: 'Try this in the app',
        startModuleHint: 'Closes this window and starts the interactive tour for this topic in the main Februus window.',
        noResults: 'Nothing found',
        toc: 'Contents',
      }
    : {
        title: 'Справка Februus',
        subtitle: 'Полное руководство пользователя',
        search: 'Поиск…',
        tips: 'Советы',
        startModule: 'Попробовать в приложении',
        startModuleHint: 'Закроет это окно и запустит интерактивный тур по этой теме в основном окне Februus.',
        noResults: 'Ничего не найдено',
        toc: 'Содержание',
      }

  return (
    <div className="h-screen w-screen flex flex-col bg-bg text-fg overflow-hidden">
      {/* Title bar */}
      <div className="drag-region h-9 flex items-center gap-2 px-3 border-b border-border-subtle bg-bg-elevated shrink-0 select-none">
        <Sparkles size={14} className="text-accent no-drag" />
        <span className="text-[12px] font-semibold tracking-wide no-drag">{ui.title}</span>
        <span className="text-[10px] text-fg-muted no-drag">— {ui.subtitle}</span>
        <div className="flex-1" />
        {!isMac && (
          <div className="flex items-center no-drag">
            <button
              type="button"
              onClick={() => window.februus.window.minimize()}
              className="h-9 w-10 inline-flex items-center justify-center text-fg-muted hover:bg-bg-subtle"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => window.februus.window.maximize()}
              className="h-9 w-10 inline-flex items-center justify-center text-fg-muted hover:bg-bg-subtle"
            >
              <Square size={12} />
            </button>
            <button
              type="button"
              onClick={() => window.februus.window.close()}
              className="h-9 w-10 inline-flex items-center justify-center text-fg-muted hover:bg-red-500/80 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* Sidebar */}
        <aside className="w-72 shrink-0 border-r border-border-subtle flex flex-col bg-bg-elevated/50">
          <div className="p-3 border-b border-border-subtle">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={ui.search}
                className="w-full pl-8 pr-3 py-2 text-[12px] rounded-lg bg-bg border border-border-subtle text-fg placeholder:text-fg-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
              />
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto p-2 space-y-1">
            {searchResults ? (
              searchResults.length === 0 ? (
                <p className="text-[12px] text-fg-muted px-2 py-4">{ui.noResults}</p>
              ) : (
                searchResults.map(({ cat, section }) => (
                  <button
                    key={`${cat.id}-${section.id}`}
                    type="button"
                    onClick={() => selectSection(cat.id, section.id)}
                    className="w-full text-left px-3 py-2 rounded-lg text-[12px] hover:bg-bg-subtle transition-colors"
                  >
                    <div className="text-fg font-medium">{section.title}</div>
                    <div className="text-[10px] text-fg-muted">{cat.title}</div>
                  </button>
                ))
              )
            ) : (
              <>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-muted px-2 py-1">
                  {ui.toc}
                </p>
                {categories.map((cat) => (
                  <div key={cat.id} className="mb-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCatId(cat.id)
                        setActiveSectionId(cat.sections[0]?.id ?? '')
                      }}
                      className={cn(
                        'w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12px] font-medium transition-colors',
                        activeCatId === cat.id
                          ? 'bg-accent/10 text-accent'
                          : 'text-fg hover:bg-bg-subtle',
                      )}
                    >
                      <span>{cat.icon}</span>
                      <span className="truncate">{cat.title}</span>
                    </button>
                    {activeCatId === cat.id && (
                      <div className="ml-4 mt-0.5 space-y-0.5">
                        {cat.sections.map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => setActiveSectionId(sec.id)}
                            className={cn(
                              'w-full flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors text-left',
                              activeSectionId === sec.id
                                ? 'bg-bg-subtle text-fg font-medium'
                                : 'text-fg-muted hover:text-fg hover:bg-bg-subtle/50',
                            )}
                          >
                            <ChevronRight
                              size={10}
                              className={cn(
                                'shrink-0 transition-opacity',
                                activeSectionId === sec.id ? 'opacity-100 text-accent' : 'opacity-0',
                              )}
                            />
                            <span className="truncate">{sec.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </nav>
        </aside>

        {/* Content */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          {activeSection && activeCat && (
            <article className="max-w-2xl mx-auto px-8 py-10">
              <div className="flex items-center gap-2 text-[11px] text-fg-muted mb-4">
                <span>{activeCat.icon}</span>
                <span>{activeCat.title}</span>
                <ChevronRight size={10} />
                <span className="text-fg">{activeSection.title}</span>
              </div>

              <h1 className="text-2xl font-bold text-fg tracking-tight leading-tight">
                {activeSection.title}
              </h1>
              <p className="mt-2 text-[14px] text-accent/90 font-medium">
                {activeSection.summary}
              </p>

              <div className="mt-8 space-y-4">
                {activeSection.body.map((para, i) => (
                  <p key={i} className="text-[14px] text-fg-muted leading-[1.75]">
                    {para}
                  </p>
                ))}
              </div>

              {activeSection.tips && activeSection.tips.length > 0 && (
                <div className="mt-8 rounded-xl border border-accent/20 bg-accent/5 p-5">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-accent mb-3">
                    <GraduationCap size={14} />
                    {ui.tips}
                  </div>
                  <ul className="space-y-2">
                    {activeSection.tips.map((tip, i) => (
                      <li
                        key={i}
                        className="text-[13px] text-fg-muted leading-relaxed flex gap-2"
                      >
                        <span className="text-accent shrink-0">·</span>
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeSection.tourModule && (
                <div className="mt-10 p-5 rounded-xl border border-border-subtle bg-bg-elevated/80">
                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-accent/15 border border-accent/25 shrink-0">
                      <BookOpen size={18} className="text-accent" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-fg">{ui.startModule}</p>
                      <p className="text-[11.5px] text-fg-muted mt-1 leading-relaxed">
                        {ui.startModuleHint}
                      </p>
                      <button
                        type="button"
                        onClick={handleStartModule}
                        className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-accent-fg text-[12px] font-medium hover:brightness-110 transition-all"
                      >
                        <Play size={14} />
                        {ui.startModule}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </article>
          )}
        </main>
      </div>
    </div>
  )
}
