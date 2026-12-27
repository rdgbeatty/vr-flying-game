import type { Group } from '@iwsdk/core';
import { enemyFieldGround, type HudAlertKind } from './flight-text.ts';
import { fitText, surface } from './panel-surface.ts';
import { sendPicture } from './pictures.ts';

const WIDTH = 512;
const HEIGHT = 136;

/** The pilot's head-up alert, above the gun sight. */
export class HudAlert {
  private readonly display = surface(WIDTH, HEIGHT, 0.34, 0.34 * HEIGHT / WIDTH);
  private shown: HudAlertKind = '';

  constructor(parent: Group) {
    this.display.mesh.name = 'Head-up alert';
    // About 6° above the line of sight, clear of the pilot's gun sight.
    this.display.mesh.position.set(0, 0.12, -1.14);
    this.display.mesh.visible = false;
    parent.add(this.display.mesh);
  }

  update(kind: HudAlertKind) {
    this.display.mesh.visible = kind !== '';
    if (kind === this.shown || !kind) return;
    this.shown = kind;
    const { context, texture } = this.display;
    context.fillStyle = '#ffbe78';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = '#5e2817';
    context.fillRect(6, 6, WIDTH - 12, HEIGHT - 12);
    if (kind === 'autopilot') {
      fitText(context, 'AUTOPILOT', WIDTH / 2, 44, WIDTH - 40, 52, 40, '#fff5e5');
      fitText(context, 'RETURNING TO FLIGHT AREA', WIDTH / 2, 98, WIDTH - 32, 42, 32, '#ffdb91');
    } else if (kind === enemyFieldGround) {
      fitText(context, 'NO REARM HERE', WIDTH / 2, 44, WIDTH - 40, 52, 40, '#fff5e5');
      fitText(context, 'ENEMY FIELD', WIDTH / 2, 98, WIDTH - 32, 42, 32, '#ffdb91');
    } else {
      fitText(context, 'STALL', WIDTH / 2, HEIGHT / 2 + 2, WIDTH - 40, 72, 36, '#fff5e5');
    }
    sendPicture(texture);
  }
}
