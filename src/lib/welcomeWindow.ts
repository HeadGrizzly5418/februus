/** Новое окно Februus открывается с `?welcome=1` — без автовосстановления проекта. */

const SESSION_KEY = 'februus:welcome-window'

export function markWelcomeWindowFromUrl(): boolean {
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('welcome') !== '1') return isWelcomeWindowSession()
    sessionStorage.setItem(SESSION_KEY, '1')
    const clean = `${window.location.pathname}${window.location.hash}`
    window.history.replaceState({}, '', clean)
    return true
  } catch {
    return false
  }
}

export function isWelcomeWindowSession(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}
