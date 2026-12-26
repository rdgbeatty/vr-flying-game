import type { ShadowEdge } from '../look/own-shadow.ts';

/**
 * The headset model named in a Quest Browser user agent, such as "Quest 2" or "Quest 3", for headset timing reports
 * ([ADR 68](../../docs/adr/68-pilot-seat-frame-time.md)). Undefined where the user agent names none.
 */
export function headsetModel(userAgent: string): string | undefined {
  if (!/OculusBrowser/i.test(userAgent)) return undefined;
  return /\b(Quest(?: (?:Pro|\d{1,2}S?))?)\b/.exec(userAgent)?.[1];
}

/**
 * The Cockpit shadows a player starts with (ADR 87). Quest 3 has the time for soft edges; older and unknown headsets start
 * without until someone measures them.
 */
export function defaultShadows(userAgent: string): ShadowEdge {
  if (!/OculusBrowser/i.test(userAgent)) return 'soft';
  return /^Quest 3S?$/.test(headsetModel(userAgent) ?? '') ? 'soft' : 'off';
}
