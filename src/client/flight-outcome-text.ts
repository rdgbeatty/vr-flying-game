import type { RunOutcome } from '../shared/run-stats.ts';
import { SIM_HZ } from '../shared/flight.ts';
import { mission } from '../shared/missions/catalog.ts';
import type { AircraftSnapshot, Snapshot } from '../shared/protocol.ts';

export interface FlightOutcomeNotice {
  kind: 'complete' | 'failed' | 'ended' | 'respawn';
  title: string;
  detail: string;
}

export function flightOutcomeText(snapshot: Snapshot, flight: AircraftSnapshot, dismissed: boolean, outcome?: RunOutcome): FlightOutcomeNotice | undefined {
  const { strike, tick, phase } = snapshot;
  const loss = flight.lossCause === 'crash' ? 'You Crashed' : 'Aircraft Lost';
  if (flight.respawnAt !== undefined) {
    const seconds = Math.ceil((flight.respawnAt - tick) / SIM_HZ);
    return { kind: 'respawn', title: loss, detail: seconds > 0 ? `Respawning in ${seconds} s` : 'Respawning…' };
  }
  if (phase !== 'debrief') return;
  if (outcome === 'ended-by-host' && !dismissed) {
    return { kind: 'ended', title: 'Mission Ended', detail: mission(snapshot.plan.mission).label };
  }
  if (strike?.complete) {
    if (dismissed) return;
    return { kind: 'complete', title: 'Mission Complete', detail: mission(snapshot.plan.mission).label };
  }
  if (flight.health === 0 || strike?.theater?.failed || strike?.defense?.stage === 'lost') {
    const detail = flight.health === 0 ? loss : strike?.activity === 'escort' ? 'The convoy was lost.' :
      strike?.defense?.stage === 'lost' ? 'The bomber was lost.' : 'A mission objective failed.';
    return { kind: 'failed', title: 'Mission Failed', detail };
  }
}
