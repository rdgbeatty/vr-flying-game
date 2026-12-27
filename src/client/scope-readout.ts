import { scopeGlass } from '../scene-assets/laser-scope.scene-asset.ts';
import { Lettering, outlinedSign } from './lettering.ts';
import { rangeText } from './laser-view.ts';
import type { LaunchState } from './scope-launch.ts';

// The words on the laser scope's glass: what the trigger will do at the top, and the range and zoom at the bottom.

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
/** What launches, said only to a gunner with a hand on the scope, so a parked beam's picture stays clear. */
const pull = { hands: 'PULL TRIGGER', desktop: 'PRESS SPACE', none: '' } as const;
export type ScopeHold = keyof typeof pull;

export class ScopeReadout {
  private readonly sign = new Lettering(size, scopeGlass * 2, 90, outlinedSign());
  readonly mesh = this.sign.mesh;
  private range = '';
  private far = false;
  private top = '';
  private color = '';
  private zoom = 0;
  private refused = false;

  constructor() {
    this.mesh.name = 'Scope readout';
    this.mesh.position.z = 0.004;
    this.mesh.visible = false;
    // Paints the letters no other sign uses before the flight, not during it.
    this.sign.clear(size);
    this.sign.line('m×½', middle, middle, size, 40, 40, plain, edge);
  }

  /**
   * Shows the scope's state, redrawn only when a word changes. For a moment after a trigger pull that launched nothing,
   * `refused` makes the reason bright and large.
   */
  show(state: LaunchState, limited: boolean, hold: ScopeHold, distance: number | undefined, zoom: number, refused: boolean) {
    // At the rim the gunner first needs to know why the beam left its spot.
    const [text, tone] = limited && !refused ? ['LIMIT', caution] as const : lines[state];
    const top = text || pull[hold];
    const range = distance === undefined ? '' : rangeText(distance);
    const far = state === 'far';
    const times = zoom === 1 && hold === 'none' ? 0 : zoom;
    if (top === this.top && tone === this.color && range === this.range && far === this.far && times === this.zoom && refused === this.refused) return;
    this.top = top;
    this.color = tone;
    this.range = range;
    this.far = far;
    this.zoom = times;
    this.refused = refused;
    const { sign } = this;
    sign.clear(size);
    if (top) sign.line(top, middle, 112, 300, refused ? 46 : 36, 24, refused ? '#ffffff' : tone, edge);
    if (range) sign.line(range, times ? 232 : middle, 398, 190, 60, 40, far ? caution : good, edge);
    if (times) sign.line(times === 0.5 ? '½×' : `${times}×`, range ? 366 : middle, 402, 80, 36, 24, plain, edge);
    sign.show();
  }
}
