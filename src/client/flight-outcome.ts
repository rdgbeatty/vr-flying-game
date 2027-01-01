import type { RunSummary } from '../shared/run-stats.ts';
import { copyRunStats } from './copy-run-stats.ts';
import { runSummaryLines } from './run-summary-text.ts';
import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry, type World } from '@iwsdk/core';
import { element } from './dom.ts';
import type { FlightOutcomeNotice } from './flight-outcome-text.ts';
import { ImmersiveMenu } from './immersive-menu.ts';
import type { MenuTile } from './lobby/lobby-menu.ts';

interface OutcomeActions {
  resume(): void;
  retry(): void;
  menu(): void;
  /** Launches the next mission ([ADR 65](../../docs/adr/65-mission-pacing.md)). */
  next(): void;
}

/**
 * A mission's result: a dialog with the choices for a browser player, and a panel in the cockpit. In VR the only choice
 * here is to fly on after a win or go back to the dispatch desk, which has all the others
 * ([ADR 99](../../docs/adr/99-back-to-the-desk.md)).
 */
export class FlightOutcome {
  private readonly dialog = element<HTMLDialogElement>('flight-outcome');
  private readonly title = element('outcome-title');
  private readonly detail = element('outcome-detail');
  private readonly resume = element<HTMLButtonElement>('outcome-continue');
  private readonly stats = element('outcome-stats');
  private readonly copy = element<HTMLButtonElement>('outcome-copy-stats');
  private summary?: RunSummary;
  private readonly retry = element<HTMLButtonElement>('outcome-retry');
  private readonly next = element<HTMLButtonElement>('outcome-next');
  private nextLabel?: string;
  private challenges = '';
  private readonly menu = element<HTMLButtonElement>('outcome-menu');
  readonly panel = new ImmersiveMenu('Flight outcome', {
    width: 0.6, pixels: [1024, 600], overlay: true, renderOrder: 910, detailSize: 33,
  });
  private readonly shade = new Mesh(new SphereGeometry(0.24, 12, 8), new MeshBasicMaterial({
    color: 0x000000, side: BackSide, transparent: true, opacity: 0.58, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  private notice?: FlightOutcomeNotice;
  private canRetry = false;

  constructor(private readonly world: World, private readonly actions: OutcomeActions) {
    this.dialog.addEventListener('cancel', (event) => event.preventDefault());
    this.resume.addEventListener('click', actions.resume);
    this.retry.addEventListener('click', actions.retry);
    this.next.addEventListener('click', actions.next);
    this.menu.addEventListener('click', actions.menu);
    this.copy.addEventListener('click', async () => {
      if (this.summary && await copyRunStats(this.summary)) this.copy.textContent = 'Stats copied';
    });
    this.shade.renderOrder = 900;
    this.shade.visible = false;
    world.createTransformEntity(this.shade);
    world.player.head.add(this.shade);
    world.player.add(this.panel.root);
  }

  get active() { return this.notice !== undefined; }

  /**
   * `next` names the mission **Fly next** launches, for the host after a completed mission
   * ([ADR 65](../../docs/adr/65-mission-pacing.md)). `challenges` lists the mission's challenges, one line each.
   */
  show(notice: FlightOutcomeNotice | undefined, immersive: boolean, canRetry = false, summary?: RunSummary, next?: string,
    challenges: readonly string[] = []) {
    const before = this.notice;
    if (!before && !notice) return;
    const newNotice = before?.kind !== notice?.kind || before?.title !== notice?.title;
    const changed = newNotice || before?.detail !== notice?.detail || canRetry !== this.canRetry || summary !== this.summary ||
      next !== this.nextLabel || challenges.join() !== this.challenges;
    this.nextLabel = next;
    this.challenges = challenges.join();
    this.summary = summary;
    this.notice = notice;
    this.canRetry = canRetry;
    if (newNotice || !immersive || !notice) {
      this.panel.root.visible = this.shade.visible = false;
      this.panel.disarm();
    }
    if (!notice) {
      this.dialog.close();
      return;
    }
    if (changed) {
      this.title.textContent = notice.title;
      this.detail.textContent = notice.detail;
      const lines = [...challenges, ...(summary ? runSummaryLines(summary) : [])];
      this.stats.replaceChildren(...lines.map(text => {
        const item = document.createElement('li');
        item.textContent = text;
        return item;
      }));
      this.stats.hidden = !lines.length;
      this.copy.hidden = !summary;
      this.copy.textContent = 'Copy stats';
      this.resume.hidden = notice.kind !== 'complete';
      this.next.hidden = notice.kind !== 'complete' || !next;
      this.next.textContent = next ? `Fly next: ${next}` : 'Fly next';
      this.resume.classList.toggle('primary', this.next.hidden);
      this.retry.hidden = notice.kind !== 'failed' && notice.kind !== 'ended' || !canRetry;
      this.menu.hidden = notice.kind === 'respawn';
      const tiles: MenuTile[] = notice.kind === 'complete' ? [
        { id: 'continue', label: 'Continue Flying', size: 'hero', primary: true, run: this.actions.resume },
        { id: 'hangar', label: 'Return to Hangar', size: 'hero', run: this.actions.menu },
      ] : [];
      this.panel.show({ title: notice.title, detail: notice.detail, notes: challenges, sections: [{ tiles }] });
    }
    if (immersive) this.dialog.close();
    else if (!this.dialog.open || newNotice) {
      if (!this.dialog.open) this.dialog.showModal();
      this.title.focus();
    }
  }

  update(active: boolean) {
    if (!this.notice) return;
    if (!this.panel.root.visible) {
      const frame = this.world.xrFrame;
      const reference = this.world.xrReferenceSpace;
      const pose = frame && reference && frame.getViewerPose(reference);
      if (!pose) return;
      // Place the panel in front of the current view, within reach of both arms, then keep it fixed in the cockpit.
      const { position, orientation } = pose.transform;
      const panel = this.panel.root;
      panel.position.set(0, -0.035, -0.6)
        .applyQuaternion(panel.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w));
      panel.position.x += position.x;
      panel.position.y += position.y;
      panel.position.z += position.z;
      panel.visible = this.shade.visible = true;
    }
    this.panel.update(this.world, active);
  }
}
