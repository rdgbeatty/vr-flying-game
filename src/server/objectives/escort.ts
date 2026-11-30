import type { Terrain } from '../../shared/terrain/index.ts';
import { convoyEnd, convoyStart, escortDuration, escortEnemies, type ConvoySnapshot } from '../../shared/missions/escort.ts';
import type { Objective, ObjectiveHost, ObjectiveStep } from './objective.ts';

const COMPLETION_POINTS = 150;
const THREAT_RANGE = 125;

const freshConvoy = (terrain: Terrain): ConvoySnapshot => ({ position: [convoyStart[0], terrain.heightAt(convoyStart[0], convoyStart[2]), convoyStart[2]], progress: 0, health: 100, failed: false });

/** Protect a moving convoy from scouts until it reaches its destination. */
export class EscortObjective implements Objective {
  readonly wave = 0;
  private readonly terrain: Terrain;
  private convoy: ConvoySnapshot;

  constructor(terrain: Terrain) {
    this.terrain = terrain;
    this.convoy = freshConvoy(terrain);
  }
  private ticks = 0;

  get failed() { return this.convoy.failed; }

  restart() {
    this.convoy = freshConvoy(this.terrain);
    this.ticks = 0;
  }

  step(host: ObjectiveHost, { pilotPresent, finished }: ObjectiveStep) {
    if (!pilotPresent || finished) return;
    const convoy = this.convoy;
    this.ticks++;
    const progress = convoy.progress = Math.min(1, this.ticks / escortDuration);
    convoy.position[0] = convoyStart[0] + (convoyEnd[0] - convoyStart[0]) * progress;
    convoy.position[2] = convoyStart[2] + (convoyEnd[2] - convoyStart[2]) * progress;
    convoy.position[1] = this.terrain.heightAt(convoy.position[0], convoy.position[2]);
    let threats = 0;
    for (const [index, target] of host.targets.entries()) {
      const destination = escortEnemies.find(({ id }) => id === target.definition.id)?.destination;
      if (!target.health || !destination) continue;
      const [x, , z] = target.definition.position;
      target.position[0] = x + (destination[0] - x) * progress + 8 * Math.sin(progress * (index + 2) * Math.PI);
      target.position[2] = z + (destination[2] - z) * progress;
      target.position[1] = this.terrain.heightAt(target.position[0], target.position[2]);
      if (Math.hypot(target.position[0] - convoy.position[0], target.position[2] - convoy.position[2]) < THREAT_RANGE) threats++;
    }
    if (this.ticks % 15 === 0) convoy.health = Math.max(0, convoy.health - threats * 2);
    convoy.failed = convoy.health === 0;
    if (progress === 1 && !convoy.failed) {
      host.addScore(COMPLETION_POINTS);
      host.complete();
    }
  }

  destroyed() {}

  snapshot() { return { convoy: { ...this.convoy, position: [...this.convoy.position] } as ConvoySnapshot }; }
}
