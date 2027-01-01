import type { Archetype } from '../../../shared/aircraft.ts';
import type { Activity } from '../../../shared/missions/catalog.ts';
import type { PlaceId } from '../../../shared/missions/places.ts';
import type { Item } from '../../../shared/progression.ts';

// What the two dispatch desks show (ADR 98). `rules.ts` works it out from the session and `Desk` draws it, so neither
// needs the other. Hands never change this state directly: a lever, toy or button calls one of the `DeskRules` verbs,
// and goes back by itself if the next state disagrees with where the hand left it.

/** Who sits in a seat. The player at this desk is always 'me' (yellow), and the other player 'friend' (orange). */
export type Who = 'me' | 'friend' | 'open';

/** A toy aircraft with its crew, the pilot first. One entry for each seat. */
export interface Toy { plane: Archetype; crew: readonly Who[] }

/** A mission's place on the map. */
export interface Site {
  /** The mission a drop here chooses: the Veteran one while that switch is on. */
  id: Activity;
  /** Painted when open, bare wood when locked. */
  open: boolean;
  /** Has a flag. */
  done: boolean;
  /** Glows: the next thing to fly. Never more than one, and none once the player's own choice is on the map. */
  next: boolean;
  /** The plan. One shared aircraft, or two one-seaters side by side, the host's first. */
  solid?: readonly Toy[];
  /** A guest's suggestion. */
  ghost?: { toys: readonly Toy[]; by: 'me' | 'friend' };
}

/** An aircraft on a shelf: the player's own, the friend's to borrow, or the shop's. */
export interface Shelf { plane: Archetype; from: 'mine' | 'friend' | 'shop'; price: number }

/** Something in a drawer. `needed` glows: the mission teaches it, and will not start until it is bought. */
export interface Trinket { item: Item; owned: boolean; price: number; needed: boolean }

/** One drawer for each aircraft the player owns, and two for what serves several: weapons, and a gunner's upgrades. */
export interface Drawer { holds: Archetype | 'weapons' | 'upgrades'; trinkets: readonly Trinket[] }

export interface Button { word: 'HOST' | 'CLOSE' | 'SURE?' | 'JOIN' | 'LEAVE'; on: boolean }

/** A game on the dial, from 0 to 99999. A full one is dim and cannot be joined. */
export interface Station { at: number; plane: Archetype; full: boolean }

export interface Radio {
  /** `quiet`: the needle rests at the left. `search`: between games, sweeping. `find`: on one. `host`: open and waiting. `full`: a friend is here. `in`: joined someone. */
  mode: 'quiet' | 'search' | 'find' | 'host' | 'full' | 'in';
  /** The needle, from 0 to 99999. */
  at: number;
  /** The five wheels: the needle's number, or the channel of the game this player is in. */
  code: string;
  stations: readonly Station[];
  host: Button;
  join: Button;
  /** The mission on the card, while a game is found. */
  card?: string;
  /** On the stand: the found game's aircraft with the empty seat open, or this crew's. */
  stand?: readonly Toy[];
}

/** The other desk, its lamp and sign, and the cable between the two. */
export interface OtherDesk {
  /** 0 is dark, 1 is lit, and between is a game that was found but not joined. */
  light: 0 | .6 | 1;
  sign: { word: string; tone: 'dark' | 'amber' | 'orange' | 'green' };
  /** `ghost`: the host of a found game. `here`: the crewmate. */
  friend: 'none' | 'ghost' | 'here';
  cable: 'off' | 'reach' | 'on' | 'go';
}

export interface DeskState {
  role: 'alone' | 'host' | 'guest';
  map: {
    place: PlaceId;
    /** Another map can be pulled across. */
    more: boolean;
    /** The switch, once the player has something to fly with it. */
    veteran?: boolean;
    sites: readonly Site[];
    /** The planned mission's name, for the plate at the front of the map. */
    title: string;
  };
  shelf: readonly Shelf[];
  drawers: readonly Drawer[];
  till: {
    /** Unknown until the flight profile opens, and in practice. */
    credits?: number;
    tray?: Item;
    /** The price flags that stand up, while something is on the tray. */
    price?: number;
    /** The crank turns. */
    ready: boolean;
  };
  /** The full-size aircraft outside: the toy in the player's hand, or the one they will fly. */
  outside: Archetype;
  /** Where the lever stands. `READY` lights with it. */
  throttle: boolean;
  friendReady: boolean;
  /** Both are ready, and the engines are starting. */
  starting: boolean;
  radio: Radio;
  other: OtherDesk;
  /** A server message with no part of the desk to show it, such as a lost connection. Empty most of the time. */
  notice: string;
}

/** Why the desk gave something back. It shows beside the hand for a moment. */
export type Refusal = 'LOCKED' | 'NOT YOURS' | 'WRONG AIRCRAFT' | 'HOST ONLY' | 'TOO FEW CREDITS' | 'OWNED' | 'BUY FIRST' | 'FULL' | 'WAIT' | 'OFFLINE';

/** What hands can do. A verb returns why it was refused, or nothing. */
export interface DeskRules {
  /** Call after any change to the session. */
  sync(): void;
  state(): DeskState;
  /** What `place` would answer, while the toy is held over a mission. */
  test(plane: Archetype, on: Activity): Refusal | undefined;
  /** A toy from a shelf is put on a mission. */
  place(plane: Archetype, on: Activity): Refusal | undefined;
  /** The player's own toy on the map, or their ghost, is moved to another mission. */
  move(on: Activity): Refusal | undefined;
  /** A guest takes their ghost off the map. */
  withdraw(): void;
  /** A toy is in the hand, or no longer. */
  hold(plane: Archetype | undefined): void;
  /** The little pilot is moved to the other seat of the shared aircraft. */
  sit(seat: 'pilot' | 'gunner'): Refusal | undefined;
  pull(): void;
  veteran(on: boolean): void;
  throttle(forward: boolean): Refusal | undefined;
  /** A trinket or a shop aircraft is put on the tray, or taken off it. */
  lay(item: Item | undefined): Refusal | undefined;
  /** The crank has gone right round. */
  crank(): Refusal | undefined;
  tune(at: number): void;
  /** One of the five wheels is turned, counted from the left. It goes round from 9 to 0 without carrying. */
  wheel(digit: number, step: 1 | -1): void;
  pressHost(): Refusal | undefined;
  pressJoin(): Refusal | undefined;
}
