import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyingRoom } from './rooms.ts';
import { Room } from '../src/server/room.ts';
import { SIM_HZ, STEP } from '../src/shared/flight.ts';
import { arcadeMissions, fromMission, nextMission } from '../src/shared/missions/plan.ts';
import { mission, type Activity } from '../src/shared/missions/catalog.ts';
import { closeSupport } from '../src/shared/missions/theater/close-support.ts';
import { coastEscortTheater } from '../src/shared/missions/theater/coast-escort.ts';
import { theaterStrike } from '../src/shared/missions/theater/theater-strike.ts';
import type { Profile } from '../src/shared/progression.ts';
import { PROTOCOL_VERSION as v, type Snapshot } from '../src/shared/protocol.ts';
import type { StrikeSnapshot } from '../src/shared/strike.ts';
import { flightOutcomeText } from '../src/client/flight-outcome-text.ts';
import { announceTicks, joinMoments, MissionEnd, missionMoment } from '../src/client/mission-moments.ts';
import { MapModel, targetsLeft, siteProgress } from '../src/client/map-model.ts';
import { theaterTargets } from '../src/client/theater-targets.ts';

// Fly next, the always-on count and the mission moments ([ADR 65](../docs/adr/65-mission-pacing.md)).

const fresh = (owned: Profile['owned'] = [], cleared: Profile['cleared'] = {}): Profile => ({ balance: 0, owned, cleared });
const steps = (room: Room, count: number) => { for (let i = 0; i < count; i++) room.step(room.tick * STEP * 1000); };

test('Fly next offers the mission a completion opens, then the next one at the same place', () => {
  const lessons: Activity[] = ['first-strike', 'line-up', 'time-on-target', 'first-bombs', 'first-flak', 'bomb-or-rearm'];
  for (let i = 0; i + 1 < lessons.length; i++) assert.equal(nextMission(lessons[i], lessons.slice(0, i)), lessons[i + 1]);
  assert.equal(nextMission('bomb-or-rearm', lessons), 'escort', 'the convoy follows the last lesson');
  assert.equal(nextMission('escort', lessons), 'outer-strike');
  assert.equal(nextMission('outer-strike', [...lessons, 'escort']), 'theater-strike', 'on to Hollow Coast without a helicopter');
  assert.equal(nextMission('outer-strike', [...lessons, 'escort'], ['kestrel']), 'rotor-strike', 'and the Islands first with one');
  assert.equal(nextMission('rotor-strike', [...lessons, 'escort', 'outer-strike'], ['kestrel']), 'supply-run');
  assert.equal(nextMission('theater-strike', ['strike', 'crew']), 'north-field-raid', 'the second half of the old Theater strike');
  assert.equal(nextMission('north-field-raid', ['strike', 'crew', 'theater-strike']), 'valley-run',
    'nothing waits on North Field, so the next uncompleted Hollow Coast mission');
  assert.equal(nextMission('valley-run', ['strike', 'crew', 'theater-strike', 'north-field-raid']), 'close-support');
  const standard = arcadeMissions.filter((id) => !mission(id).veteran);
  assert.equal(nextMission('intercept', standard), 'veteran-intercept', 'Veteran missions once every Standard one is done');
  assert.equal(nextMission('veteran-intercept', standard), 'veteran-theater-strike');
  assert.equal(nextMission('intercept', arcadeMissions.filter((id) => id !== 'intercept')), undefined, 'nothing left to fly');
});

/** A Bulwark crew on Theater strike, launched from the briefing. */
function strikeCrew() {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  room.setProfile('host', 'host', fresh(['bulwark'], { strike: 90, crew: 80 }));
  room.setProfile('guest', 'guest', fresh());
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'theater-strike', aircraft: ['bulwark'] } }, 0), undefined);
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('guest', { v, type: 'claim', seat: 'blue/observer' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  steps(room, 2);
  return room;
}

test('after a completed mission the host flies the next one with the same aircraft and seats', () => {
  const room = strikeCrew();
  const run = room.snapshot().strike!.run;
  assert.equal(room.snapshot().next, undefined, 'nothing to offer before the mission is complete');
  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 1, run }, 0), undefined);
  assert.equal(room.snapshot().plan.mission, 'theater-strike', 'ignored before completion');

  room['strike']!['complete'] = true;
  steps(room, 1);
  const done = room.snapshot();
  assert.equal(done.phase, 'debrief');
  assert.equal(done.next, 'north-field-raid');
  assert.match(room.handle('guest', { v, type: 'fly-next', seq: 1, run }, 0)!, /host/);
  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 1, run: run + 7 }, 0), undefined);
  assert.equal(room.snapshot().plan.mission, 'theater-strike', 'a stale run is ignored');

  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 2, run }, 0), undefined);
  steps(room, 1);
  const next = room.snapshot();
  assert.equal(next.phase, 'flying', 'launched without a stop in the briefing');
  assert.equal(next.plan.mission, 'north-field-raid');
  assert.deepEqual(next.plan.aircraft, ['bulwark']);
  assert.deepEqual(Object.keys(next.plan).sort(), ['aircraft', 'mission'], 'a plan carries no difficulty (ADR 64)');
  assert.deepEqual(next.seats.filter(({ occupant }) => occupant).map(({ id, occupant }) => [id, occupant]),
    [['blue/pilot', 'host'], ['blue/observer', 'guest']]);
  assert.equal(next.strike?.activity, 'north-field-raid');
  assert.equal(next.strike?.complete, false);
  assert.equal(next.next, undefined);
});

test('Fly next waits in the briefing when the crew cannot fly the next mission yet', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  // Only the two helicopter missions are left.
  const cleared = Object.fromEntries(arcadeMissions.filter((id) => !['rotor-strike', 'supply-run', 'veteran-supply-run'].includes(id)).map((id) => [id, 90]));
  room.setProfile('host', 'host', fresh(['bulwark'], cleared));
  assert.equal(room.handle('host', { v, type: 'plan', plan: { mission: 'outer-strike', aircraft: ['bulwark'] } }, 0), undefined);
  room.handle('host', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  room.handle('host', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  steps(room, 2);
  const run = room.snapshot().strike!.run;
  room['strike']!['complete'] = true;
  steps(room, 1);
  assert.equal(room.snapshot().next, 'rotor-strike');
  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 2, run }, 0), undefined);
  const briefing = room.snapshot();
  assert.equal(briefing.phase, 'briefing', 'the Low-level strike needs a helicopter, which no one here has unlocked');
  assert.equal(briefing.plan.mission, 'rotor-strike', 'the next mission is chosen for the crew');
  assert.deepEqual(briefing.plan.aircraft, ['bulwark'], 'the crew keeps its aircraft');
  assert.match(briefing.issue!, /needs a helicopter/, 'the briefing says what the mission needs, not which aircraft to buy');
});

test('Fly next swaps an aircraft that cannot fly the mission for one the crew owns', () => {
  const room = new Room('ABC1234567', { mode: 'arcade' });
  room.join('host');
  room.join('guest');
  const cleared = Object.fromEntries(arcadeMissions.filter((id) => mission(id).lesson || id === 'escort').map((id) => [id, 90]));
  room.setProfile('host', 'host', fresh([], cleared));
  room.setProfile('guest', 'guest', fresh(['kestrel']));
  assert.equal(room.handle('host', { v, type: 'plan', plan: fromMission('outer-strike') }, 0), undefined);
  assert.deepEqual(room.snapshot().plan.aircraft, ['trainer', 'trainer']);
  room.handle('guest', { v, type: 'ready', ready: true }, 0);
  assert.equal(room.handle('host', { v, type: 'launch' }, 0), undefined);
  steps(room, 2);
  const run = room.snapshot().strike!.run;
  room['strike']!['complete'] = true;
  steps(room, 1);
  assert.equal(room.handle('host', { v, type: 'fly-next', seq: 1, run }, 0), undefined);
  const next = room.snapshot();
  assert.equal(next.phase, 'flying');
  assert.equal(next.plan.mission, 'rotor-strike');
  assert.deepEqual(next.plan.aircraft, ['helicopter'], 'the guest\'s Kestrel carries the crew');
  assert.ok(next.seats.every(({ occupant }) => occupant));
});

/** Theater strike's opening snapshot, with every unit spawned. */
function opening() {
  const room = flyingRoom('ABC1234567', 'shared', 'theater-strike');
  steps(room, SIM_HZ + 2);
  const strike = room.snapshot().strike!;
  strike.targets = theaterTargets(strike, theaterStrike, () => 0);
  assert.equal(strike.targets.filter(({ active }) => active).length, theaterStrike.units.length);
  return strike;
}

const unitsOf = (group: string) => theaterStrike.units.flatMap((unit, i) => unit.group === group ? [i] : []);
function killing(strike: StrikeSnapshot, indices: readonly number[], achieved: readonly string[] = []): StrikeSnapshot {
  const theater = { ...strike.theater!, achieved: [...strike.theater!.achieved, ...achieved] };
  return { ...strike, theater, targets: strike.targets.map((target, i) => indices.includes(i) ? { ...target, health: 0 } : target) };
}

test('the count of targets left covers open primary sites only', () => {
  const strike = opening();
  const sites = siteProgress(theaterStrike, strike);
  const primaries = unitsOf('depot').length + unitsOf('table').length;
  assert.equal(targetsLeft(strike, sites), primaries, 'the Millbridge yards and the guns are optional');
  const after = killing(strike, unitsOf('yards'));
  assert.equal(targetsLeft(after, siteProgress(theaterStrike, after)), primaries);
});

test('objective kills, a falling site and the completion each make a moment; optional guns do not', () => {
  const strike = opening();
  const [first, ...rest] = unitsOf('depot');
  const total = unitsOf('depot').length + unitsOf('table').length;
  const kill = killing(strike, [first]);
  assert.deepEqual(missionMoment(strike, kill), { kind: 'kill', title: 'Target destroyed', detail: `${total - 1} left`,
    position: strike.targets[first].position });
  assert.equal(missionMoment(strike, killing(strike, unitsOf('depot-aa'))), undefined, 'guns pass quietly');
  assert.equal(missionMoment(strike, killing(strike, unitsOf('yards').slice(0, 1)))?.kind, 'bonus');
  assert.equal(missionMoment(strike, strike), undefined);

  const fallen = killing(kill, rest, ['depot']);
  const cleared = { ...fallen, theater: { ...fallen.theater!, checkpoint: [400, 'Gorge depot'] as [number, string] } };
  const site = missionMoment(kill, cleared);
  assert.equal(site?.kind, 'site');
  assert.equal(site?.title, `${theaterStrike.sites.depot.label} destroyed`);
  assert.equal(site?.detail, '1 site to go · Checkpoint');
  assert.ok(site?.position, 'the fireball goes where the last target fell');
  // The checkpoint can come a snapshot after the site. The site keeps its banner and says both.
  const alone = missionMoment(kill, fallen)!, saved = missionMoment(fallen, cleared)!;
  assert.equal(alone.detail, '1 site to go');
  assert.deepEqual(saved, { kind: 'checkpoint', title: 'Checkpoint', detail: 'Gorge depot' });
  assert.deepEqual(joinMoments(alone, saved), site);
  assert.equal(joinMoments(undefined, saved), saved);
  const next = missionMoment(strike, kill)!;
  assert.equal(joinMoments(alone, next), next);
  assert.equal(missionMoment(cleared, { ...cleared }), undefined, 'a checkpoint is announced once');

  const complete = { ...cleared, complete: true };
  assert.deepEqual(missionMoment(cleared, complete), { kind: 'complete', title: 'Mission complete', detail: 'Theater strike' });
  assert.equal(missionMoment(complete, { ...complete }), undefined, 'announced once');
  assert.equal(missionMoment(strike, { ...cleared, run: strike.run + 1 }), undefined, 'a new run starts quietly');
});

test('the debrief popup waits for the completion announcement', () => {
  const room = strikeCrew();
  room['strike']!['complete'] = true;
  steps(room, 1);
  const snapshot: Snapshot = room.snapshot();
  const flight = snapshot.aircraft[0];
  const seen = snapshot.tick;
  assert.equal(flightOutcomeText(snapshot, flight, false, undefined, seen + announceTicks), undefined);
  assert.equal(flightOutcomeText({ ...snapshot, tick: seen + announceTicks }, flight, false, undefined, seen + announceTicks)?.kind,
    'complete');
  assert.equal(flightOutcomeText(snapshot, flight, false)?.kind, 'complete', 'without an announcement it opens at once');
});

test('Close air support announces each wave, each repair and danger to the fort', () => {
  const room = flyingRoom('ABC1234567', 'shared', 'close-support');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const objective = room['strike']!['objective'] as unknown as { damageAsset(id: string, amount: number): void };
  const look = () => {
    const strike = room.snapshot().strike!;
    strike.targets = theaterTargets(strike, closeSupport, () => 0);
    return strike;
  };
  /** Holds the crew over the fort and collects the banners, one for each snapshot that has one. */
  let last = look();
  const banners = (ticks: number) => {
    const seen: string[] = [];
    for (let i = 0; i < ticks; i++) {
      for (const { state } of room['aircraft'].values()) state.position = [-600, 600, 2450];
      steps(room, 1);
      const strike = look(), moment = missionMoment(last, strike);
      if (moment) seen.push(`${moment.kind}: ${moment.title} · ${moment.detail}`);
      last = strike;
    }
    return seen;
  };
  const beat = (group: string) => { for (const target of room['strike']!['targets']) if ('group' in target.definition && target.definition.group === group) target.health = 0; };

  assert.deepEqual(banners(3), ['wave: Wave 1 of 4 · Valley Road']);
  // The trucks drive in: a warning before they shoot, then their fire.
  assert.deepEqual(banners(260 * SIM_HZ), ['alarm: Fort Lowen in danger · Attackers within 500 m',
    'alarm: Fort Lowen under fire · Attackers at the gate', 'alarm: Fort Lowen under fire · Half its health is gone']);
  beat('w1-valley');
  assert.deepEqual(banners(3), ['site: Wave 1 beaten · Fort repaired · Checkpoint']);
  assert.deepEqual(banners(20 * SIM_HZ), ['wave: Wave 2 of 4 · Hook Gully · AA gun on the ridge']);
  // The fort falls, and the crew goes back to the pause: no second fanfare, but the wave is announced again.
  objective.damageAsset('fort', 200);
  assert.deepEqual(banners(6 * SIM_HZ), []);
  assert.equal(last.theater!.stage, 'rest-1');
  assert.deepEqual(banners(20 * SIM_HZ), ['wave: Wave 2 of 4 · Hook Gully · AA gun on the ridge']);
  beat('ridge-gun');
  assert.deepEqual(banners(3), ['bonus: Target destroyed · Bonus target']);
});

test('Convoy escort warns of danger to the convoy, announces each repair and points at the leading truck', () => {
  const room = flyingRoom('ABC1234567', 'shared', 'coast-escort');
  room.join('pilot');
  room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0);
  const range = room['strike']!;
  const look = () => {
    const snapshot = room.snapshot(), strike = snapshot.strike!;
    strike.targets = theaterTargets(strike, coastEscortTheater, () => 0);
    return snapshot;
  };
  let last = look();
  const banners = (ticks: number, done = () => false) => {
    const seen: string[] = [];
    for (let i = 0; i < ticks && !done(); i++) {
      // High above the plain, out of everything's way.
      for (const { state } of room['aircraft'].values()) { state.position = [-2000, 900, 1500]; state.velocity = [0, 0, -44]; }
      steps(room, 1);
      const next = look(), moment = missionMoment(last.strike!, next.strike!);
      if (moment) seen.push(`${moment.kind}: ${moment.title} · ${moment.detail}`);
      last = next;
    }
    return seen;
  };
  const alive = (group: string) => range['targets'].filter(({ definition, health }) => 'group' in definition && definition.group === group && health);
  const beat = (group: string) => { for (const target of alive(group)) target.health = 0; };
  const convoy = () => last.strike!.theater!.assets![0][0];

  assert.deepEqual(banners(400 * SIM_HZ, () => convoy() < 90), ['alarm: Convoy in danger · Attackers within 500 m',
    'alarm: Convoy under fire · Attackers in range']);
  // The waypoint is on the truck that leads, not where its ambush began.
  const lead = alive('pass')[0], { waypoint } = new MapModel().update(last, 'blue');
  assert.ok(Math.hypot(waypoint!.x - lead.position[0], waypoint!.z - lead.position[2]) < 1);
  beat('pass');
  assert.deepEqual(banners(3), ['site: Pass Road patrol destroyed · Convoy repaired · Checkpoint']);
  assert.equal(convoy(), 100);
});

test('the countdown after a win belongs to its own game, whatever the clock and run number of the last one', () => {
  const seen = (code: string, tick: number, phase: Snapshot['phase'], run = 0) =>
    ({ code, tick, phase, strike: { run, complete: phase === 'debrief' } }) as unknown as Snapshot;
  const ending = new MissionEnd();
  ending.receive(seen('FIRSTGAME1', 31_399, 'flying'));
  assert.equal(ending.until, undefined);
  ending.receive(seen('FIRSTGAME1', 31_400, 'debrief'));
  ending.receive(seen('FIRSTGAME1', 31_410, 'debrief'));
  assert.equal(ending.until, 31_400 + announceTicks, 'counted from the end, not from each snapshot');
  // A new game counts its runs from 0 again and its ticks from its own start. This once waited five minutes.
  ending.receive(seen('NEXTGAME02', 17_900, 'debrief'));
  assert.equal(ending.until, 17_900 + announceTicks);
  ending.receive(seen('NEXTGAME02', 17_950, 'flying', 1));
  assert.equal(ending.until, undefined, 'a retry has nothing to count');
  ending.receive(seen('NEXTGAME02', 20_000, 'debrief', 1));
  assert.equal(ending.until, 20_000 + announceTicks);
  ending.receive(undefined);
  assert.equal(ending.until, undefined);
  assert.equal(announceTicks / SIM_HZ, 5);
});

test('in VR a lost or ended mission says when the hangar comes, and a win asks first', () => {
  const room = strikeCrew();
  const now = room.snapshot(), craft = now.aircraft[0];
  const over = (strike: Partial<StrikeSnapshot>) => ({ ...now, phase: 'debrief', strike: { ...now.strike!, ...strike } }) as Snapshot;
  const home = now.tick + 4.2 * SIM_HZ;
  assert.equal(flightOutcomeText(over({ complete: true }), craft, false, undefined, home, home), undefined, 'its banner comes first');
  const asked = flightOutcomeText(over({ complete: true }), craft, false, undefined, now.tick, now.tick);
  assert.deepEqual(asked, { kind: 'complete', title: 'Mission Complete', detail: mission(now.plan.mission).label }, 'with no time to be gone by');
  assert.equal(flightOutcomeText(over({ complete: true }), craft, true, undefined, now.tick, now.tick), undefined, 'and only once');
  assert.deepEqual(flightOutcomeText(over({ theater: { ...now.strike!.theater!, failed: true } }), craft, false, undefined, home, home),
    { kind: 'failed', title: 'Mission Failed', detail: 'A mission objective failed · Hangar in 5 s' });
  assert.match(flightOutcomeText(over({}), craft, false, 'ended-by-host', home, home)!.detail, / · Hangar in 5 s$/);
  assert.match(flightOutcomeText(over({ theater: { ...now.strike!.theater!, failed: true } }), craft, false, undefined, 0, 0)!.detail, / · Hangar…$/);
  assert.equal(flightOutcomeText(over({ theater: { ...now.strike!.theater!, failed: true } }), craft, false)!.detail, 'A mission objective failed.', 'a browser keeps its choices');
});
