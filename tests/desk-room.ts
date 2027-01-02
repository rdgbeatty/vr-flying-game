import { Group } from '@iwsdk/core';
import { Rules } from '../src/client/lobby/desk/rules.ts';
import { ClientSession } from '../src/client/session.ts';

// The real hangar with both desks in it, without a browser, for what flies about in it. Its pictures are blank.

/** Enough of a page to make a picture on: it takes every drawing and draws nothing. */
function blankPage() {
  const pen = (w: number, h: number): unknown => new Proxy({} as Record<string, unknown>, {
    get: (kept, name: string) => kept[name] ?? (() => name === 'measureText' ? { width: 10 }
      : name === 'createImageData' || name === 'getImageData' ? { data: new Uint8ClampedArray(4 * w * h) } : pen(w, h)),
    set: (kept, name: string, value) => { kept[name] = value; return true; },
  });
  const createElement = () => {
    const page: Record<string, unknown> = { width: 1, height: 1 };
    page.getContext = () => pen(page.width as number, page.height as number);
    return page;
  };
  Object.assign(globalThis, { document: { createElement, createElementNS: createElement } });
}

const idle = () => {};
/** A player alone at their desk, with the trainer on the apron. */
export async function hangarRoom() {
  if (!('document' in globalThis)) blankPage();
  const [{ hangar }, { Desk }] = await Promise.all([import('../src/client/lobby/dispatch/hangar.ts'), import('../src/client/lobby/desk/desk.ts')]);
  const session = new ClientSession({ online: true, send: idle, connect: idle, disconnect: idle }, { load: () => null, save: idle },
    { changed: idle, snapshot: idle, joined: idle, left: idle, cleared: idle, rejected: idle }, 'sandbox');
  session.notice = '';
  const scene = new Group(), desk = new Desk(scene, new Rules(session), idle), { park } = hangar(scene);
  park('trainer');
  scene.updateMatrixWorld(true);
  return { scene, desk, solids: desk.solids };
}
