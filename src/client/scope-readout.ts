import { scopeGlass } from '../scene-assets/laser-scope.scene-asset.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { rangeText } from './laser-view.ts';
import type { LaunchState } from './scope-launch.ts';

// The words on the laser scope's glass: what stops a launch at the top, and the range at the bottom. A launch that will go
// says nothing here, because the lit trigger beside the grip shows it.

const size = 512, middle = size / 2;
const good = '#7dff8a', caution = '#ffb35c', plain = '#eefaf8', stopped = '#ff9a80', edge = '#000000';

const lines: Record<LaunchState, readonly [text: string, color: string]> = {
  ready: ['', good],
  guiding: ['GUIDING', plain],
  'no-pilot': ['NO PILOT', caution],
  empty: ['NO MISSILES', stopped],
  cooling: ['WAIT', caution],
  sky: ['AIM AT GROUND', caution],
  far: ['TOO FAR', caution],
};

export class ScopeReadout {
  private readonly sign = new Lettering(size, scopeGlass * 2, 60, outlinedSign());
  readonly mesh = this.sign.mesh;
  private range = '';
  private far = false;
  private top = '';
  private color = '';
  private refused = false;
  private times = 0;
  /** The gunship's screen has no rim with a scale, so its zoom is in words. */
  private readonly wide: boolean;

  constructor(wide = false) {
    this.wide = wide;
    this.mesh.name = 'Scope readout';
    this.mesh.position.z = 0.004;
    this.mesh.visible = false;
    // Paints the letters no other sign uses before the flight, not during it.
    this.sign.clear(size);
    this.sign.line('m', middle, middle, size, 40, 40, plain, edge);
  }

  /**
   * Shows the scope's state, redrawn only when a word changes. For a moment after a trigger pull that launched nothing,
   * `refused` makes the reason bright and large.
   */
  show(state: LaunchState, limited: boolean, distance: number | undefined, refused: boolean, times: number) {
    // At the rim the gunner first needs to know why the beam left its spot.
    const [top, tone] = limited && !refused ? ['LIMIT', caution] as const : lines[state];
    const range = distance === undefined ? '' : rangeText(distance);
    const far = state === 'far';
    if (top === this.top && tone === this.color && range === this.range && far === this.far && refused === this.refused &&
      (times === this.times || !this.wide)) return;
    this.top = top;
    this.color = tone;
    this.range = range;
    this.far = far;
    this.refused = refused;
    this.times = times;
    const { sign } = this;
    sign.clear(size);
    if (top) sign.line(top, middle, 112, 300, refused ? 46 : 36, 24, refused ? '#ffffff' : tone, edge);
    if (range) sign.line(range, middle, 398, 190, 60, 40, far ? caution : good, edge);
    if (this.wide) sign.line(times < 1 ? 'WIDE' : `${times}x`, 462, 398, 96, 40, 30, plain, edge);
    sign.show();
  }
}
