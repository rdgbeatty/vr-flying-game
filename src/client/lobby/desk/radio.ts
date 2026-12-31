import { BufferAttribute, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Object3D } from '@iwsdk/core';
import { crewedAircraft } from '../../../shared/missions/plan.ts';
import type { Archetype } from '../../../shared/aircraft.ts';
import { ball, box, brass, dark, drum, flat, fuse, group, matte, moving, pi, slab, station, steel } from '../dispatch/parts.ts';
import type { Sheet } from '../dispatch/print.ts';
import { amber, Cap, crewed, Figures, glows, ink, label, letters, panel, plinth, spot } from './fittings.ts';
import { Key, Knob, Wheel } from './hands.ts';
import type { DeskState, Radio, Refusal } from './state.ts';
import type { Bench } from './things.ts';
import { yellow } from './toys.ts';

// The radio labelled MULTIPLAYER (ADR 98): one set that opens, finds, joins and closes games.

const stop = 0xff6b4a,
  near = 0xff8f45,
  grey = 0x8d8a78;
/** The window behind the needle, and where on it the dial's two ends are. */
const glass = { x: -0.06, z: -0.026, w: 0.276, h: 0.068 },
  margin = 0.035;
const along = (at: number) => glass.x - glass.w / 2 + glass.w * (margin + ((1 - 2 * margin) * at) / 100_000);
/** One whole turn of the knob takes the needle this far. */
const reach = 60_000;

/** An aircraft seen from above, pointing up. */
function outline(c: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, plane: Archetype) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.fillStyle = c.strokeStyle = color;
  c.lineCap = c.lineJoin = 'round';
  const stroke = (width: number, ...lines: [number, number, number, number][]) => {
    c.lineWidth = width;
    for (const [ax, ay, bx, by] of lines) {
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
    }
  };
  if (plane === 'helicopter') {
    stroke(0.1, [-0.6, -0.75, 0.6, 0.45], [0.6, -0.75, -0.6, 0.45]);
    c.beginPath();
    c.ellipse(0, -0.15, 0.24, 0.42, 0, 0, pi * 2);
    c.fill();
    stroke(0.13, [0, 0.2, 0, 0.85], [-0.22, 0.85, 0.22, 0.85]);
  } else {
    const twin = crewedAircraft(plane);
    stroke(twin ? 0.26 : 0.22, [0, -0.72, 0, 0.75]);
    stroke(0.3, [-0.95, -0.12, 0.95, -0.12]);
    stroke(0.17, [-0.36, 0.74, 0.36, 0.74]);
    if (twin) stroke(0.24, [-0.45, -0.4, -0.45, 0.05], [0.45, -0.4, 0.45, 0.05]);
  }
  c.restore();
}

const says: Partial<Record<Radio['mode'], readonly [string, string, string]>> = {
  host: ['OPEN', '1 OF 2', '#ffc23a'],
  full: ['FULL', '2 OF 2', '#7df0a0'],
  in: ['JOINED', '2 OF 2', '#7df0a0'],
};

export class RadioSet {
  readonly root: Group;
  private readonly window: Sheet;
  private readonly card: Group;
  private readonly cardWord: Sheet;
  private readonly needle: Mesh;
  private readonly sweep: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly knob: Knob;
  private readonly knobTop: Group;
  private readonly figures: Figures;
  private readonly hostCap: Cap;
  private readonly joinCap: Cap;
  private readonly hostKey: Key;
  private readonly joinKey: Key;
  private readonly wheels: Wheel[] = [];
  private readonly stand: Group;
  private stood = '';
  private at = 0;
  private searching = false;

  constructor({ ring: desk, print, hands, rules, act }: Bench, place: Group) {
    this.root = place;
    slab(place, 0.44, 0.24, 0.15, 0.024, 0x7a3f22, 0, 0.124, 0);
    slab(place, 0.446, 0.008, 0.156, 0.024, brass, 0, 0.004, 0);
    slab(place, 0.446, 0.008, 0.156, 0.024, 0x5e2d18, 0, 0.245, 0);
    const f = panel(place, 0, 0.124, 0.0755);
    slab(f, 0.424, 0.004, 0.224, 0.014, flat(0xe6d5a8));
    label(f, 'MULTIPLAYER', 0.4, 0.036, 0, -0.089);

    slab(f, glass.w + 0.014, 0.005, glass.h + 0.014, 0.008, brass, glass.x, 0.002, glass.z);
    slab(f, glass.w, 0.004, glass.h, 0.006, matte(0x0c2126), glass.x, 0.004, glass.z);
    this.window = print.sheet(f, glass.w, glass.h, 900, glass.x, 0.0066, glass.z);
    this.sweep = moving(
      new Mesh(new PlaneGeometry(0.085, glass.h), new MeshBasicMaterial({ color: 0x9dffc0, vertexColors: true, transparent: true, depthWrite: false })),
    );
    // It fades out behind, as a radar's sweep does.
    this.sweep.geometry.setAttribute('color', new BufferAttribute(new Float32Array([1, 1, 1, 0, 1, 1, 1, 0.8, 1, 1, 1, 0, 1, 1, 1, 0.8]), 4));
    this.sweep.rotation.x = -pi / 2;
    this.sweep.position.set(glass.x, 0.0072, glass.z);
    f.add(this.sweep);
    this.needle = moving(box(f, 0.0024, 0.0016, glass.h, flat(0xff3b22), along(0), 0.008, glass.z));

    const dial = group(f, 0.15, 0, -0.028);
    drum(dial, 0.044, 0.006, brass, 0, 0.004, 0, 0.044, 40);
    this.knobTop = moving(group(dial, 0, 0.006, 0));
    drum(this.knobTop, 0.035, 0.034, yellow, 0, 0.017, 0, 0.0325, 40);
    for (let i = 0; i < 18; i++) box(station(this.knobTop, i * 20, 0.0343, 0.016), 0.0045, 0.03, 0.003, 0xd39a12);
    box(this.knobTop, 0.005, 0.002, 0.024, dark, 0, 0.0345, -0.018);
    fuse(this.knobTop);
    const middle = spot(dial, desk, 0, 0.02, 0),
      out = spot(dial, desk, 0, 1.02, 0).sub(middle),
      right = spot(dial, desk, 1, 0.02, 0).sub(middle);
    this.knob = hands.add(
      new Knob('dial', 0.075, middle, out, right, (by) => {
        this.at = Math.min(99_999, Math.max(0, this.at + (by / (2 * pi)) * reach));
        rules.tune(this.at);
        act();
      }),
    );
    this.knob.glow = glows(this.knobTop);

    label(f, 'CODE', 0.044, 0.018, -0.188, 0.066, '#7a3f22', undefined);
    const row = group(f, -0.1, 0.017, 0.066);
    box(row, 0.13, 0.002, 0.05, dark, 0, -0.0125, 0);
    this.figures = new Figures(row, 5, 0.0246, 0.021);
    for (const s of [-1, 1]) box(row, 0.126, 0.004, 0.0034, yellow, 0, -0.003, s * 0.021);
    for (let i = 0; i < 5; i++) {
      const at = spot(row, desk, (i - 2) * 0.0246, 0, 0),
        wheel = hands.add(
          new Wheel(`digit-${i}`, 0.034, at, new Vector3(0, 1, 0), (by) => {
            rules.wheel(i, by);
            act();
          }),
        );
      const mark = moving(box(row, 0.021, 0.003, 0.0045, flat(amber), (i - 2) * 0.0246, -0.0025, 0.0265));
      mark.visible = false;
      wheel.glow = (state) => {
        mark.visible = state !== 'idle';
      };
      this.wheels.push(wheel);
    }

    const press = (x: number, words: readonly string[], name: string, pushed: () => Refusal | undefined) => {
      const cap = new Cap(f, x, 0.066, 0.078, 0.05, words);
      const key = hands.add(new Key(name, 0.078, 0.05, () => act(pushed())).settle(at(cap.root), desk));
      key.glow = cap.glow;
      fuse(cap.root);
      return [cap, key] as const;
    };
    [this.hostCap, this.hostKey] = press(0.03, ['HOST', 'CLOSE', 'SURE?'], 'host', () => rules.pressHost());
    [this.joinCap, this.joinKey] = press(0.152, ['JOIN', 'LEAVE'], 'join', () => rules.pressJoin());

    const mast = group(place, -0.195, 0.248, -0.045);
    mast.rotation.z = 0.12;
    drum(mast, 0.006, 0.2, steel, 0, 0.1, 0, 0.003, 12);
    ball(mast, 0.011, 0.011, 0.011, yellow, 0, 0.206, 0);
    const base = group(place, 0.075, 0.249, 0.004);
    plinth(base, 0.052);
    this.stand = moving(group(base));
    this.card = moving(group(place, -0.085, 0.285, -0.03));
    this.card.rotation.x = 1.32;
    slab(this.card, 0.15, 0.003, 0.05, 0.005, flat(0xeedfb2));
    fuse(this.card);
    this.cardWord = print.sheet(this.card, 0.14, 0.034, 420, 0, 0.0022, 0);
  }

  show({ radio }: DeskState) {
    const { mode, stations, host, join, card, stand } = radio,
      message = says[mode],
      free = !message;
    this.searching = mode === 'search';
    this.sweep.visible = this.searching;
    this.needle.visible = free;
    this.needle.position.x = along(radio.at);
    this.at = radio.at;
    this.figures.set(radio.code);
    this.knob.on = free;
    for (const wheel of this.wheels) wheel.on = free;
    this.window.draw(JSON.stringify([message, mode !== 'quiet', stations, mode === 'find' && radio.at]), (c, w, h) => {
      c.fillStyle = free && mode === 'quiet' ? '#0c2329' : '#12343c';
      c.fillRect(0, 0, w, h);
      if (message) {
        letters(c, message[0], w * 0.34, h * 0.53, h * 0.62, message[2], w * 0.56);
        letters(c, message[1], w * 0.8, h * 0.53, h * 0.36, '#e9dcb8', w * 0.32);
        return;
      }
      const live = mode !== 'quiet',
        put = (value: number) => w * (margin + ((1 - 2 * margin) * value) / 100_000);
      c.fillStyle = live ? '#ffe9b0' : '#8d8362';
      for (let i = 0; i <= 40; i++) c.fillRect(put(i * 2500) - (i % 5 ? 1 : 2), 0, i % 5 ? 2 : 4, i % 5 ? h * 0.12 : h * 0.2);
      const found = mode === 'find' ? stations.reduce((best, one) => (Math.abs(one.at - radio.at) < Math.abs(best.at - radio.at) ? one : best)) : undefined;
      for (const one of stations) {
        const x = put(one.at),
          on = one === found;
        if (on) {
          const g = c.createRadialGradient(x, h * 0.58, 2, x, h * 0.58, h * 0.62);
          g.addColorStop(0, one.full ? '#9a8f7788' : '#ff9a50aa');
          g.addColorStop(1, '#ff9a5000');
          c.fillStyle = g;
          c.fillRect(x - h, 0, 2 * h, h);
        }
        outline(c, x, h * 0.6, h * (on ? 0.3 : 0.235), one.full ? '#6f6a58' : on ? '#ffd9b0' : live ? '#ff9a50' : '#b5713f', one.plane);
      }
    });
    this.hostCap.show(host.word, host.word === 'HOST' ? (host.on ? 0xf5b921 : grey) : stop, host.word !== 'HOST');
    this.joinCap.show(join.word, join.word === 'LEAVE' ? stop : join.on ? near : grey, join.on);
    this.hostKey.on = host.on;
    // A full game's JOIN can still be pushed, to be told that it is full.
    this.joinKey.on = join.on || mode === 'find';
    this.card.visible = this.cardWord.shown = Boolean(card);
    if (card) this.cardWord.draw(card, (c, w, h) => letters(c, card.toUpperCase(), w / 2, h * 0.54, h * 0.86, ink, w * 0.98));
    const stood = JSON.stringify(stand ?? null);
    if (stood !== this.stood) {
      this.stood = stood;
      this.stand.clear();
      if (stand) {
        const toy = crewed(stand, stand.length > 1 ? 0.12 : 0.15);
        toy.position.y = 0.05;
        toy.rotation.y = pi - 0.55;
        drum(this.stand, 0.0028, 0.05, brass, 0, 0.03, 0);
        this.stand.add(toy);
      }
    }
  }

  update(now: number, dt: number, travel: number) {
    this.figures.update(dt);
    this.knobTop.rotation.y = (-this.at / reach) * 2 * pi;
    if (this.searching) {
      // The sweep crosses in a second and a half, and squeezes against the window's ends rather than leaving it.
      const at = (now / 1500) % 1.25,
        right = Math.min(1, at),
        left = Math.max(0, at - 0.3),
        wide = Math.max(0.001, right - left) * glass.w;
      this.sweep.scale.x = wide / 0.085;
      this.sweep.position.x = glass.x - glass.w / 2 + left * glass.w + wide / 2;
    }
    this.hostCap.press(this.hostKey.depth, travel);
    this.joinCap.press(this.joinKey.depth, travel);
  }

  settle() {
    this.figures.settle();
  }
}
/** The top of a cap, where a finger meets it. */
function at(root: Object3D) {
  return group(root, 0, Cap.high - Key.travel, 0);
}
