export async function fetchDeviceId(): Promise<string | null> {
  const res = await window.februus?.auth?.getDeviceId?.()
  if (!res?.ok || !res.deviceId) return null
  return res.deviceId
}
