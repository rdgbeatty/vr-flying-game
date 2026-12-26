import { CanvasTexture, Group, MeshStandardMaterial, Object3D } from '@iwsdk/core';
import {
  arc, badge, ball, batch, box, brass, dark, decal, deg, drum, edge, enamel, flat, group,
  ivory, label, lettering, metal, pi, ring, screw, shadow, slab, station, steel, teal, texture, walnut
} from './parts.ts';
import { aircraft, fleet, type Plane } from './hangar.ts';
import { island, type Job } from './island.ts';

import type { DispatchState } from './model.ts';
import { mission } from '../../../shared/missions/catalog.ts';
import { missionGoal } from '../lobby-text.ts';

export type Action = 'menu' | 'more' | 'missions' | 'seat' | 'host' | 'join' | 'pilot' | 'gunner' | 'launch' | 'previous' | 'next' | 'runway' | Job | Plane;
const ink = '#132f39', cream = '#fff0c8', orange = '#c44523';
const top = .80;
const angle = 51;
const print = metal(ivory, .01, .75);

function slip(host: boolean, title = "", detail = "", note = "") {
  return texture(600, 880, c => {
    c.fillStyle = host ? '#fff1c9' : '#ffcb68'; c.fillRect(0, 0, 600, 880);
    c.fillStyle = host ? '#174852' : '#da502a'; c.fillRect(0, 0, 600, 32);
    badge(c, 300, 116, 61);
    c.fillStyle = ink;
    for (let i = 16; i < 590; i += 22)c.fillRect(i, 197, 13, 4);
    lettering(c, title, 300, 281, 94, ink, 554);
    c.fillRect(32, 352, 536, 7);
    lettering(c, detail, 300, 410, 67, ink, 500);
    lettering(c, note, 300, 501, 54, host ? ink : orange, 505);
    for (let i = 0; i < 7; i++)c.fillRect(38, 584 + 38 * i, 524, 2);
  });
}
function tickets(parent: Group, hit: Map<Object3D, Action>) {
  const base = station(parent, -angle, .695, top);
  const wood = metal(0x824325, .06, .51);
  shadow(base, .56, .38, 0, .002, 0);
  slab(base, .447, .032, .219, .019, wood, 0, .021);
  slab(base, .45, .007, .22, .018, brass, 0, .014);
  const rack = group(base, 0, .151, -.035);
  rack.rotation.x = 58 * deg;
  slab(rack, .439, .023, .301, .014, wood, 0, -.022, 0);
  slab(rack, .415, .01, .279, .012, dark, 0, -.008);
  const slips = [true, false].map(host => {
    const x = host ? -.104 : .104;
    const bundle = group(rack, x, 0, 0);
    slab(bundle, .187, .017, .264, .009, print, 0, .003);
    const ticket = decal(bundle, .185, .263, slip(host), 0, .012, 0);
    for (const side of [-1, 1]) drum(bundle, .005, .0007, 0x795536, side * .079, .0128, -.111);
    hit.set(bundle, host ? 'host' : 'join');
    const lip = group(rack, x, .034, .096);
    slab(lip, .212, .04, .091, .006, wood);
    slab(lip, .192, .006, .057, .005, brass, 0, .023, 0);
    slab(lip, .176, .003, .046, .004, 0x233b39, 0, .027);
    const caption = label(lip, host ? 'HOST GAME' : 'JOIN GAME', .156, .026, 0, .029, 0);
    for (const d of [-1, 1]) screw(lip, d * .09, .027, 0, .003);
    hit.set(lip, host ? 'host' : 'join');
    batch(lip);
    return { bundle, ticket, caption };
  });
  for (const x of [-.214, 0, .214]) slab(rack, .012, .059, .106, .003, wood, x, .024, .089);
  batch(rack);
  return slips;
}
function readiness(parent: Group, hit: Map<Object3D, Action>) {
  const stand = station(parent, angle, .67, top);
  shadow(stand, .59, .39, 0, .002, 0);
  slab(stand, .454, .033, .265, .022, 0x673623, 0, .019);
  const panel = group(stand, 0, .118, -.014);
  panel.rotation.x = 37 * deg;
  slab(panel, .434, .078, .26, .025, 0x7d4025, 0, -.031);
  slab(panel, .426, .01, .252, .024, brass, 0, .012);
  slab(panel, .418, .009, .244, .021, enamel, 0, .018);
  for (const x of [-.188, .188]) for (const z of [-.101, .101]) screw(panel, x, .024, z);
  label(panel, 'READY', .111, .026, -.079, .023, -.079);
  for (const x of [-.158, .005]) box(panel, .035, .001, .002, edge, x, .023, -.079);
  const lamps = ([true, false]).map(pilot => {
    const x = pilot ? -.14 : -.016;
    const socket = group(panel, x, .022, 0);
    drum(socket, .046, .016, dark, 0, .009, 0);
    drum(socket, .044, .014, brass, 0, .018, 0, .041);
    ring(socket, .038, .003, edge, 0, .027, 0);
    const glass = metal(0x254744, .12, .24);
    const lens = ball(socket, .035, .025, .035, glass, 0, .026, 0);
    const halo = decal(socket, .181, .181, texture(128, 128, c => {
      const g = c.createRadialGradient(64, 64, 28, 64, 64, 64);
      g.addColorStop(0, '#7eff68a5'); g.addColorStop(.46, '#95ff6b39'); g.addColorStop(1, '#96ff7700');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    }), 0, .031, 0);
    ring(socket, .032, .0007, steel, 0, .035, 0);
    const inner = ring(socket, .023, .0007, steel, 0, .044, 0);
    const check = label(socket, '✓', .043, .034, 0, .047, 0, '#13442e');
    slab(socket, .108, .006, .036, .005, edge, 0, .004, .071);
    const name = label(socket, pilot ? 'PILOT' : 'GUNNER', .094, .021, 0, .008, .071, ink);
    hit.set(socket, pilot ? 'pilot' : 'gunner');
    return { glass, name, lens, halo, inner, check };
  });
  const ignition = group(panel, .118, .022, -.003);
  label(ignition, 'LAUNCH', .124, .024, 0, .001, -.076);
  drum(ignition, .066, .009, dark, 0, .006);
  drum(ignition, .058, .017, steel, 0, .015, 0, .056);
  ring(ignition, .05, .004, brass, 0, .024);
  drum(ignition, .042, .014, brass, 0, .025);
  drum(ignition, .029, .007, 0x603d24, 0, .031);
  box(ignition, .009, .002, .047, dark, 0, .035, 0);
  const key = group(ignition, 0, .035, 0);
  box(key, .01, .047, .024, brass, 0, .016);
  const head = slab(key, .065, .009, .038, .012, brass, 0, .046, 0);
  head.rotation.z = pi / 2;
  const hoop = ring(key, .019, .003, steel, 0, .064, .029);
  hoop.rotation.x = 0;
  const tab = group(key, 0, .066, .046);
  tab.rotation.y = -.17; tab.rotation.x = .16;
  slab(tab, .035, .005, .115, .006, 0xc5331a, 0, 0, .059);
  ring(tab, .006, .0016, brass, 0, .003, .011);
  for (const x of [-.014, .014]) box(tab, .0007, .0003, .096, ivory, x, .0026, .06);
  hit.set(ignition, 'launch');
  batch(panel);
  return { key, lamps };
}

function turntable(parent: Group, hit: Map<Object3D, Action>) {
  arc(parent, .297, .499, -40, 40, top + .006, .012, brass);
  arc(parent, .302, .493, -39.5, 39.5, top + .014, .008, 0x164045);
  const bays = [-1, 0, 1].map(i => {
    const bay = station(parent, i * 24, .398, top + .018);
    const plinth = group(bay, 0, .002, -.014);
    drum(plinth, .081, .01, dark, 0, .005);
    drum(plinth, .077, .008, brass, 0, .012);
    drum(plinth, .073, .005, 0x244f52, 0, .018);
    const rim = ring(plinth, .071, .002, brass, 0, .021);
    drum(plinth, .013, .022, brass, 0, .03, 0, .006);
    slab(bay, .127, .006, .032, .006, 0x113337, 0, .017, .072);
    const words = label(bay, '', .114, .019, 0, .021, .072);
    const craft = group(plinth, 0, .042);
    return { bay, rim, words, craft };
  });
  for (const dir of [-1, 1]) {
    const key = station(parent, dir * 38, .425, top + .012);
    drum(key, .026, .014, brass, 0, .007);
    drum(key, .023, .014, 0x854e29, 0, .016);
    drum(key, .022, .009, edge, 0, .022);
    label(key, dir < 0 ? '◀' : '▶', .027, .027, 0, .027, 0, ink);
    hit.set(key, dir < 0 ? 'previous' : 'next');
  }
  return bays;
}
function replaceInk(m: ReturnType<typeof label>, t: CanvasTexture) {
  m.material.map?.dispose();
  m.material.map = t;
}

export function desk(parent: Group) {
  const targets = new Map<Object3D, Action>();
  const root = group(parent);
  const wood = walnut();
  arc(root, .327, 1.056, -73, 73, top - .238, .335, teal);
  arc(root, .306, 1.075, -74, 74, top - .128, .019, brass);
  arc(root, .294, 1.09, -75, 75, top - .076, .057, 0x522a1a);
  arc(root, .281, 1.096, -75, 75, top - .057, .009, edge);
  arc(root, .273, 1.103, -75, 75, top - .026, .052, wood);
  arc(root, .274, .284, -75, 75, top - .017, .033, brass);
  arc(root, 1.092, 1.104, -75, 75, top - .021, .043, brass);
  for (const r of [.291, 1.077, 1.088]) arc(root, r, r + .003, -74, 74, top + .0005, .0015, brass);
  for (const d of [-1, 1]) {
    const band = station(root, d * 33, .811, top + .002);
    box(band, .004, .001, .53, brass);
    for (const r of [.32, .71, 1.035]) screw(station(root, d * 72, r, top), 0, .001, 0, .008);
    const line = station(root, d * 73.8, .685, top + .001);
    box(line, .004, .001, .75, brass);
    for (let a = 6; a < 71; a += 9) screw(station(root, d * a, 1.059, top), 0, .001, 0, .005);
    for (let i = 0; i < 10; i++) {
      const rib = station(root, (i + .5) * 7.1 * d, .329, top - .27);
      box(rib, .003, .186, .006, dark);
    }
  }
  const { table, posts, brief } = island(root);
  const runway = group(table, 0, .031, .119);
  runway.rotation.y = pi * .63;
  targets.set(runway, 'runway');
  const slips = tickets(root, targets);
  const { key, lamps } = readiness(root, targets);
  const bays = turntable(root, targets);
  const models = fleet.map(plane => aircraft(plane, .144));
  const inserts = fleet.map(plane => aircraft(plane, .11));
  const selected = flat(0xffcd47);
  const chosenFace = metal(0xbc3b1b, .1, .45);
  const note = station(root, -angle, .475, .846);
  note.rotation.x = 18 * deg;
  slab(note, .294, .078, .089, .011, 0x532919, 0, -.026);
  slab(note, .288, .004, .082, .009, brass, 0, .013);
  slab(note, .276, .003, .071, .007, dark, 0, .016);
  const indicator = label(note, '', .255, .059, 0, .018, 0);
  const placard = station(root, angle, .475, .842);
  placard.rotation.x = 19 * deg;
  slab(placard, .29, .074, .074, .008, 0x5d3522, 0, -.028);
  slab(placard, .282, .004, .068, .008, edge, 0, .011, 0);
  const status = label(placard, '', .255, .053, 0, .014, 0);
  for (const post of posts) targets.set(post.root, post.job);
  const resting = new MeshStandardMaterial({ color: teal, metalness: .21, roughness: .38 });
  targets.set(note, 'menu');
  targets.set(placard, 'seat');
  targets.set(brief, 'missions');
  const muted = metal(0x524e48);
  for (const side of [-1, 1]) {
    const tab = group(table, side * .213, .022, .201);
    tab.rotation.y = side * .43;
    tab.rotation.x = .32;
    slab(tab, .092, .012, .051, .009, brass);
    slab(tab, .085, .004, .045, .006, dark, 0, .008);
    label(tab, side < 0 ? 'MENU' : 'MORE ›', .073, .022, 0, .0105, 0);
    targets.set(tab, side < 0 ? 'menu' : 'more');
  }
  const text = (m: ReturnType<typeof label>, value: string, color = cream) => {
    const stamp = value + color;
    if (m.name === stamp) return;
    m.name = stamp;
    replaceInk(m, texture(640, 110, c => lettering(c, value.toUpperCase(), 320, 59, 92, color, 612)));
  };
  function preview(state: DispatchState, over?: Job) {
    let id = state.mission;
    posts.forEach((p, i) => {
      const hot = p.job === over;
      if (hot && state.signs[i]) id = state.signs[i];
      const active = over ? hot : state.signs[i] === state.mission;
      p.plate.scale.setScalar(hot ? 1.12 : 1);
      p.face.material = active ? chosenFace : state.available[i] ? resting : muted;
      p.pin.material = active ? selected : brass;
      p.trail.visible = active;
    });
    const def = mission(id);
    const goal = !over && !state.signs.includes(id) ? mission(id).label :
      def.objective === 'targets' ? def.targets.length + ' TARGETS • ' + (def.loadout.bomb === 'none' ? 'GUNS ONLY' : 'GUNS + BOMBS') :
        missionGoal(id);
    text(brief, goal.length > 35 ? def.label : goal);
  }
  function display(state: DispatchState) {
    const { inRoom, hosting, room, role } = state;
    const n = fleet.findIndex(item => item.id === state.plane);
    runway.clear();
    runway.add(inserts[n]);
    posts.forEach((p, i) => {
      const id = state.signs[i];
      p.root.visible = !!id;
      if (id) text(p.name, (state.available[i] ? '' : '× ') + mission(id).label);
    });
    preview(state);
    bays.forEach(({ bay, craft, rim, words }, i) => {
      const slot = state.rack * 3 + i;
      const item = fleet[slot];
      craft.clear();
      models[slot].rotation.y = pi - .35;
      craft.add(models[slot]);
      rim.material = slot === n ? selected : brass;
      text(words, (state.unlocked[slot] ? '' : '× ') + item.paint.title, slot === n ? '#ffd665' : cream);
      targets.set(bay, item);
    });
    slips.forEach(({ bundle, ticket, caption }, i) => {
      bundle.position.z = inRoom && hosting === (i === 0) ? -.045 : 0;
      replaceInk(ticket, i === 0 ?
        slip(true, inRoom ? room.toUpperCase() : 'NEW FLIGHT', state.sandbox ? 'PRACTICE' : 'ARCADE', state.listed ? 'LISTED' : 'INVITE ONLY') :
        slip(false, inRoom ? 'CREW' : 'FIND CREW', inRoom ? role.toUpperCase() : 'LISTED GAMES', inRoom ? 'BRIEFING' : 'OR INVITE CODE'));
      text(caption, inRoom ? i ? 'BRIEFING' : 'COPY INVITE' : i ? 'JOIN GAME' : 'HOST GAME');
    });
    key.visible = hosting;
    key.rotation.y = state.launch ? 0 : .55;
    lamps.forEach(({ glass, name, lens, halo, inner, check }, i) => {
      const { lit, name: title } = state.lamps[i];
      halo.visible = check.visible = lit;
      inner.visible = !lit;
      glass.color.set(lit ? 0x29c946 : 0x365655);
      glass.emissive.set(lit ? 0x50f369 : 0x102223);
      glass.emissiveIntensity = lit ? .68 : .4;
      lens.scale.y = lit ? .019 : .025;
      text(name, (i === state.mine ? 'MY ' : '') + title, ink);
    });
    replaceInk(indicator, texture(900, 204, c => {
      lettering(c, room.toUpperCase(), 450, 58, 95, cream, 878);
      lettering(c, role.toUpperCase(), 450, 155, 70, '#ffbc5e', 878);
    }));
    replaceInk(status, texture(940, 198, c => {
      lettering(c, state.status.toUpperCase(), 470, 58, 94, ink, 920);
      lettering(c, mission(state.mission).label.toUpperCase(), 470, 149, 76, ink, 920);
    }));
  }
  return { posts, bays, runway, targets, display, preview, brief };
}
