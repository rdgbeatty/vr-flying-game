import { type BufferGeometry, Group, InputComponent, Matrix4, Mesh, Quaternion, Vector3, type World } from '@iwsdk/core';
import { PaintMaterial } from '../../../look/paint-material.ts';
import { gloveGeometry } from '../../../scene-assets/gloves.ts';
import type { CrewPose, DeskFigure } from '../../../shared/crew-pose.ts';
import { gestureTargets } from '../../gesture-targets.ts';
import type { PlayerRig } from '../../player-rig.ts';
import type { ClientSession } from '../../session.ts';
import type { Shot } from '../../audio/mixer.ts';
import { hangar } from '../dispatch/hangar.ts';
import type { LobbyMenu } from '../lobby-menu.ts';
import { Desk } from './desk.ts';
import { sides, type HandInput, type Side } from './hands.ts';
import { Rules, runUp } from './rules.ts';
import { seated } from './second.ts';
import { stand } from './solids.ts';

/** The hangar floats this far above the islands, whose scenery stays loaded for the flight. */
const height = 512;
/** Milliseconds between two poses sent to the friend. */
const beat = 100;

export interface DispatchActions {
  /** Redraws the lobby and updates the game-directory subscription. */
  changed(): void;
  sound(name: Shot, volume: number, rate?: number): void;
}

/**
 * The hangar's two dispatch desks (ADR 98): the VR lobby and briefing as things to pick up and work. `Rules` decides what
 * a hand's work does and `Desk` draws it. This puts them in the world, reads the controllers, and shows the friend.
 */
export class Dispatch {
  readonly root = new Group();
  readonly eye = new Vector3(seated.x, height + seated.y, seated.z);
  private readonly desk: Desk;
  private readonly rules: Rules;
  private readonly park: ReturnType<typeof hangar>['park'];
  private readonly gloves: Record<Side, { mesh: Mesh; fist: BufferGeometry; point: BufferGeometry }>;
  private readonly input: Record<Side, HandInput & { was: boolean }>;
  private readonly head = new Vector3();
  private readonly inverse = new Matrix4();
  private readonly ray = new Matrix4();
  private readonly from = new Vector3();
  private readonly size = new Vector3();
  private readonly station = { eye: [seated.x, seated.y, seated.z] as [number, number, number], heading: 0 };
  private menu?: LobbyMenu;
  /** The player opened the full menu in place of the desk. */
  private expanded = false;
  /** They have flown since the desk was last on show. */
  private flew = false;
  private running = 0;
  private browsed = false;
  private sent = 0;
  private readonly world: World;
  private readonly session: ClientSession;
  private readonly actions: DispatchActions;

  constructor(world: World, session: ClientSession, actions: DispatchActions) {
    this.world = world;
    this.session = session;
    this.actions = actions;
    this.root.position.y = height;
    this.root.visible = false;
    world.createTransformEntity(this.root);
    this.rules = new Rules(session);
    this.desk = new Desk(this.root, this.rules, actions.sound);
    const { park, prepare } = hangar(this.root);
    this.park = park;
    // The rest is made a little at a time while the page is still flat. In the headset each part would be a stumble,
    // and the big aircraft used to be one the first time that its toy was picked up.
    const ahead = () => {
      if (prepare()) setTimeout(ahead, 30);
      else {
        this.desk.prepare();
        setTimeout(sort, 30);
      }
    };
    const sort = () => { if (this.desk.solids.prepare()) setTimeout(sort, 10); };
    setTimeout(ahead, 30);
    const leather = new PaintMaterial({ vertexColors: true, gloss: 0.15 });
    const glove = (side: 1 | -1) => {
      const fist = gloveGeometry(side, 'fist'), point = gloveGeometry(side, 'point'), mesh = stand(new Mesh(point, leather));
      mesh.visible = false;
      this.root.add(mesh);
      return { mesh, fist, point };
    };
    this.gloves = { left: glove(-1), right: glove(1) };
    const hand = (side: Side) => ({
      tracked: false,
      at: new Vector3(),
      turn: new Quaternion(),
      closed: true,
      grip: false,
      trigger: false,
      release: false,
      was: true,
      pulse: (strength: number, ms: number) => {
        const pad = world.input.xr.gamepads[side]?.gamepad as
          (Gamepad & { hapticActuators?: { pulse(strength: number, ms: number): Promise<boolean> }[] }) | undefined;
        void pad?.hapticActuators?.[0]?.pulse(strength, ms).catch(() => {});
      },
    });
    this.input = { left: hand('left'), right: hand('right') };
    if (import.meta.env.DEV) gestureTargets(this.desk.ring, (add) => this.desk.targets(add));
  }

  /** Listed flights are on show, which needs the directory. */
  get browsing() {
    return this.root.visible && this.rules.browsing;
  }

  /** Swaps the desk and the full menu. */
  toggle() {
    this.expanded = this.root.visible;
    this.menu?.open('home');
  }

  /** Call when the session, the menu or a setting changed. The desk is for VR; browser players keep their menu. */
  render(menu: LobbyMenu, immersive: boolean) {
    this.menu = menu;
    this.desk.sync();
    // A flight ends at the desk, whatever the player last used here.
    if (this.session.seat.seat) {
      this.flew = true;
      this.expanded = false;
    }
    const show = immersive && menu.page === 'home' && !this.expanded && !this.session.seat.seat;
    if (show !== this.root.visible) {
      this.desk.reset();
      if (show && this.flew) this.desk.face();
      this.flew &&= !show;
      this.input.left.was = this.input.right.was = true;
    }
    this.root.visible = show;
  }

  /** Every frame that the desk is on show. */
  update(now: number, dt: number, rig: PlayerRig) {
    const { world, desk, input, session } = this,
      visible = world.session?.visibilityState === 'visible';
    this.root.updateWorldMatrix(true, false);
    this.inverse.copy(this.root.matrixWorld).invert();
    for (const side of sides) {
      const hand = input[side],
        glove = this.gloves[side],
        pad = world.input.xr.gamepads[side],
        source = world.input.xr.getPrimaryInputSource(side);
      // Tracked hands have no grip to close, so they use the full menu.
      if (visible && source?.hand) {
        this.toggle();
        return;
      }
      const space = source?.gripSpace;
      hand.tracked = Boolean(visible && pad && space && world.xrReferenceSpace && world.xrFrame?.getPose(space, world.xrReferenceSpace));
      glove.mesh.visible = hand.tracked;
      if (!hand.tracked) continue;
      const node = world.player.gripSpaces[side];
      node.updateWorldMatrix(true, false);
      hand.at.setFromMatrixPosition(node.matrixWorld).applyMatrix4(this.inverse);
      // A controller's grip leans back from the way the player points it, so the hand's direction is that of the pointing ray.
      const ray = world.player.raySpaces[side];
      ray.updateWorldMatrix(true, false);
      this.ray.multiplyMatrices(this.inverse, ray.matrixWorld).decompose(this.from, hand.turn, this.size);
      hand.grip = pad!.getButtonPressed(InputComponent.Squeeze);
      hand.trigger = pad!.getButtonPressed(InputComponent.Trigger);
      hand.release = pad!.getButtonPressed(side === 'left' ? InputComponent.X_Button : InputComponent.A_Button);
      hand.closed = hand.grip || hand.trigger;
      glove.mesh.geometry = hand.closed ? glove.fist : glove.point;
      glove.mesh.position.copy(hand.at);
      glove.mesh.quaternion.copy(hand.turn);
      const menu = pad!.getButtonPressed(side === 'left' ? InputComponent.Y_Button : InputComponent.B_Button);
      if (menu && !hand.was) {
        this.toggle();
        return;
      }
      hand.was = menu;
    }
    world.player.head.updateWorldMatrix(true, false);
    this.head.setFromMatrixPosition(world.player.head.matrixWorld).applyMatrix4(this.inverse);
    this.rules.step(dt);
    desk.update(now, dt, input, this.head);
    const picture = desk.unseen();
    if (picture) world.renderer.initTexture(picture);

    // Only a player who could join is sent the list of open games.
    if (this.browsing !== this.browsed) {
      this.browsed = this.browsing;
      this.actions.changed();
    }
    const { starting } = desk.state;
    this.running = starting ? Math.min(1, this.running + dt / runUp) : Math.max(0, this.running - dt);
    this.park(desk.outside, this.running);

    // The friend sees this player's head and hands, how far their desk is turned, and the toy in their hand.
    const { snapshot, playerId } = session,
      figures = snapshot?.players === 2 ? snapshot.desks : undefined;
    let friend: DeskFigure | undefined;
    if (figures) for (const id in figures) if (id !== playerId) friend = figures[id];
    // Without a pose, as when they take the headset off, they sit still.
    desk.second.follow(friend);
    if (!snapshot || snapshot.players < 2 || snapshot.phase !== 'briefing') return;
    if (now - this.sent < beat) return;
    const pose = rig.sampleCrewPose(this.root, this.station, input) as CrewPose | undefined;
    if (!pose) return;
    this.sent = now;
    session.sendDesk({ pose, turn: desk.degrees, ...(desk.holding ? { held: desk.holding } : {}) });
  }
}
