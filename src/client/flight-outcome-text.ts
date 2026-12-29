import type { RunOutcome } from '../shared/run-stats.ts';
import { SIM_HZ } from '../shared/flight.ts';
import { mission } from '../shared/missions/catalog.ts';
import type { AircraftSnapshot, Snapshot } from '../shared/protocol.ts';

export interface FlightOutcomeNotice {
  kind: 'complete' | 'failed' | 'ended' | 'respawn';
  title: string;
  detail: string;
}

/**
 * The cockpit's result for this seat. A completed mission is announced by the moment banner first: its popup waits
 * until `announcedAt`, the tick the countdown ends ([ADR 65](../../docs/adr/65-mission-pacing.md)).
 */
export function flightOutcomeText(snapshot: Snapshot, flight: AircraftSnapshot, dismissed: boolean, outcome?: RunOutcome,
  announcedAt = -Infinity): FlightOutcomeNotice | undefined {
  const { strike, tick, phase } = snapshot;
  const loss = flight.lossCause === 'crash' ? 'You Crashed' :
    flight.lossCause === 'objective' ? mission(snapshot.plan.mission).theater?.defeat ?? 'Objective Lost' : 'Aircraft Lost';
  if (flight.respawnAt !== undefined) {
    const seconds = Math.ceil((flight.respawnAt - tick) / SIM_HZ);
    const action = flight.checkpoint ? `Back to ${flight.checkpoint}` : 'Respawning';
    return { kind: 'respawn', title: loss, detail: seconds > 0 ? `${action} in ${seconds} s` : `${action}…` };
  }
  if (phase !== 'debrief') return;
  if (outcome === 'ended-by-host' && !dismissed) {
    return { kind: 'ended', title: 'Mission Ended', detail: mission(snapshot.plan.mission).label };
  }
  if (strike?.complete) {
    if (dismissed || tick < announcedAt) return;
    return { kind: 'complete', title: 'Mission Complete', detail: mission(snapshot.plan.mission).label };
  }
  if (flight.health === 0 || strike?.theater?.failed || strike?.defense?.stage === 'lost') {
    const detail = flight.health === 0 ? loss : strike?.activity === 'escort' ? 'The convoy was lost.' :
      strike?.defense?.stage === 'lost' ? 'The bomber was lost.' : 'A mission objective failed.';
    return { kind: 'failed', title: 'Mission Failed', detail };
  }
}
