/** A control stays disarmed at the crew screen until it is neutral away from the screen. */
export function readyAfterMenu(wasReady: boolean, atScreen: boolean, neutral: boolean): boolean {
  return !atScreen && (wasReady || neutral);
}
