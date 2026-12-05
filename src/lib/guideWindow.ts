/** Окно справки Februus открывается с `?guide=1`. */

const SESSION_KEY = 'februus:guide-window'
const INITIAL_SECTION_KEY = 'februus:guide-initial-section'
const LAST_SECTION_LS_KEY = 'februus-guide-last-section-v1'

export interface GuideInitialSection {
  catId: string
  sectionId: string
}

export function markGuideWindowFromUrl(): boolean {
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('guide') !== '1') return isGuideWindowSession()
    sessionStorage.setItem(SESSION_KEY, '1')
    const cat = params.get('cat')
    const section = params.get('section')
    if (cat && section) {
      sessionStorage.setItem(
        INITIAL_SECTION_KEY,
        JSON.stringify({ catId: cat, sectionId: section } satisfies GuideInitialSection),
      )
    }
    const clean = `${window.location.pathname}${window.location.hash}`
    window.history.replaceState({}, '', clean)
    return true
  } catch {
    return false
  }
}

export function isGuideWindowSession(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function consumeGuideInitialSection(): GuideInitialSection | null {
  try {
    const raw = sessionStorage.getItem(INITIAL_SECTION_KEY)
    if (!raw) return null
    sessionStorage.removeItem(INITIAL_SECTION_KEY)
    return JSON.parse(raw) as GuideInitialSection
  } catch {
    return null
  }
}

/** Последний открытый раздел справки (персистентно между сессиями). */
export function readGuideLastSection(): GuideInitialSection | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(LAST_SECTION_LS_KEY)
    if (!raw) return null
    return JSON.parse(raw) as GuideInitialSection
  } catch {
    return null
  }
}

export function saveGuideLastSection(catId: string, sectionId: string): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(
    LAST_SECTION_LS_KEY,
    JSON.stringify({ catId, sectionId } satisfies GuideInitialSection),
  )
}
