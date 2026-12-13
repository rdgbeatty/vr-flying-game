/**
 * The headset model named in a Quest Browser user agent, such as "Quest 2" or "Quest 3", for headset timing reports
 * ([ADR 68](../../docs/adr/68-pilot-seat-frame-time.md)). Undefined where the user agent names none.
 */
export function headsetModel(userAgent: string): string | undefined {
  if (!/OculusBrowser/i.test(userAgent)) return undefined;
  return /\b(Quest(?: (?:Pro|\d{1,2}S?))?)\b/.exec(userAgent)?.[1];
}
