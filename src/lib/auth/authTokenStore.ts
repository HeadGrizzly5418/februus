export let activeAuthToken: string | null = null;
export let activeDeviceId: string | null = null;

export function setActiveAuthToken(token: string | null) {
  activeAuthToken = token;
}

export function setActiveDeviceId(id: string | null) {
  activeDeviceId = id;
}
