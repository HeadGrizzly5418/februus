/** Desktop notifications via Electron main IPC or Web Notifications API. */

export async function showOsNotification(
  title: string,
  body: string,
): Promise<boolean> {
  if (typeof window !== 'undefined' && window.februus?.notify?.show) {
    const res = await window.februus.notify.show(title, body)
    if (res.ok) return true
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') {
      new Notification(title, { body, silent: false })
      return true
    }
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission()
      if (perm === 'granted') {
        new Notification(title, { body, silent: false })
        return true
      }
    }
  }
  return false
}

export async function ensureNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window !== 'undefined' && window.februus?.notify?.show) {
    return 'granted'
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.requestPermission()
}
