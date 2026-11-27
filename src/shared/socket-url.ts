import { SOCKET_PATH } from './protocol.ts';

export function publicSocketUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('VITE_FLIGHT_SOCKET_URL must be an absolute wss:// URL ending in /flight.');
  }
  if (url.protocol !== 'wss:' || url.href !== `${url.origin}${SOCKET_PATH}`) {
    throw new Error('VITE_FLIGHT_SOCKET_URL must use wss:// and /flight, without credentials, a query, or a fragment.');
  }
  return url;
}
