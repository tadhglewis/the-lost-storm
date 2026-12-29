import type { Content } from '../../sim/content/types.ts';
import { isFields } from '../../sim/content/read.ts';
import { eventsFor, seenBy } from '../../sim/copy/events.ts';
import type { CopySent } from '../../sim/copy/frame.ts';
import { frameFor, freshSent } from '../../sim/copy/frame.ts';
import type { CopyLeft, CopyServerFrame } from '../../sim/copy/protocol.ts';
import { COPY_LIMITS, readSeq } from '../../sim/copy/protocol.ts';
import { nearestWalkable } from '../../sim/nav/grid.ts';
import type { SaveData } from '../../sim/save.ts';
import { readSave } from '../../sim/save.ts';
import type { Command } from '../../sim/world/command-types.ts';
import { findHero } from '../../sim/world/heroes.ts';
import { endParty } from '../../sim/world/party-end.ts';
import { joinParty, leaveParty } from '../../sim/world/party-join.ts';
import type { World, WorldEvent } from '../../sim/world/types.ts';
import { shutWay } from '../copy/copy-game.ts';
import { changedZone } from '../world-ticks.ts';
import { readGuestCommand } from './guest-command.ts';
import { arrivingSave } from './guest-save.ts';

export const SHARED_WORLD = {
  sendMs: 66,
  awayMs: 10_000,
  search: 8,
  beside: 1.5,
  heldCommands: 240,
} as const;

interface Guest {
  readonly id: string;
  hero: number | null;
  entry: { readonly save: unknown; readonly fresh: boolean } | null;
  sent: CopySent;
  commands: Command[];
  events: WorldEvent[];
  ack: number | null;
  frameSeq: number;
  awaySince: number | null;
}

export interface SharedWorldOptions {
  readonly content: Content;
  readonly clock: () => number;
  readonly post: (guest: string, frame: CopyServerFrame) => void;
}

export interface SharedWorld {
  hosting(): boolean;
  heroOf(guest: string): number | null;
  hear(guest: string, message: unknown): void;
  away(guest: string, away: boolean): void;
  gone(guest: string): void;
  commands(world: World, own: readonly Command[]): Command[];
  stepped(world: World, events: readonly WorldEvent[]): WorldEvent[];
  close(world: World): void;
}

function besideFirst(world: World, place: number): { readonly x: number; readonly z: number } {
  const { pos } = world.player;
  const angle: number = (place * Math.PI * 2) / 3;
  const wanted = { x: pos.x + Math.sin(angle) * SHARED_WORLD.beside, z: pos.z + Math.cos(angle) * SHARED_WORLD.beside };
  return nearestWalkable(world.grid, wanted, SHARED_WORLD.search) ?? pos;
}

function open(world: World): boolean {
  return world.wake === null && world.zone.duel === null && world.player.alive;
}

export function createSharedWorld(options: SharedWorldOptions): SharedWorld {
  const { content, clock, post } = options;
  const guests: Map<string, Guest> = new Map<string, Guest>();
  const shut: WorldEvent[] = [];
  let sentAt: number = Number.NEGATIVE_INFINITY;

  const guestFor = (id: string): Guest => {
    const known: Guest | undefined = guests.get(id);
    if (known !== undefined) return known;
    const guest: Guest = { id, hero: null, entry: null, sent: freshSent(), commands: [], events: [], ack: null, frameSeq: 1, awaySince: null };
    guests.set(id, guest);
    return guest;
  };

  const inside = (): Guest[] => [...guests.values()].filter((guest: Guest): boolean => guest.hero !== null);

  const letGo = (world: World, guest: Guest): void => {
    if (guest.hero !== null) leaveParty(world, guest.hero);
    guest.hero = null;
    guest.commands = [];
    guest.events = [];
    if (inside().length === 0) endParty(world);
  };

  const turnAway = (world: World, guest: Guest, reason: CopyLeft): void => {
    letGo(world, guest);
    guests.delete(guest.id);
    post(guest.id, { type: 'copy_left', reason });
  };

  const letIn = (world: World, guest: Guest, entry: { readonly save: unknown; readonly fresh: boolean }): void => {
    if (entry.fresh || guest.hero === null || findHero(world, guest.hero) === null) {
      const save: SaveData | null = readSave(content, entry.save);
      if (save === null) {
        turnAway(world, guest, 'refused');
        return;
      }
      if (guest.hero !== null) letGo(world, guest);
      const arriving: SaveData = arrivingSave(world, save);
      guest.hero = joinParty(world, arriving, besideFirst(world, inside().length)).id;
      Object.assign(world, { nextItemUid: Math.max(world.nextItemUid, arriving.nextItemUid) });
    }
    guest.entry = null;
    guest.sent = freshSent();
    guest.commands = [];
    guest.events = [];
    guest.ack = null;
    guest.frameSeq = 1;
    post(guest.id, { type: 'copy_enter', zone: world.zone.id, hero: guest.hero });
  };

  const send = (world: World): void => {
    for (const guest of inside()) {
      if (guest.hero === null || guest.awaySince !== null || guest.entry !== null) continue;
      post(guest.id, {
        type: 'copy_frame',
        frame: frameFor(world, guest.hero, guest.sent),
        events: eventsFor(world, guest.events, guest.hero).slice(-COPY_LIMITS.events),
        ack: guest.ack,
        frameSeq: guest.frameSeq,
      });
      guest.frameSeq += 1;
      guest.events = [];
    }
  };

  return {
    hosting: (): boolean => guests.size > 0,
    heroOf: (id: string): number | null => guests.get(id)?.hero ?? null,
    hear(id: string, message: unknown): void {
      if (!isFields(message)) return;
      switch (message['type']) {
        case 'copy_enter':
          Object.assign(guestFor(id), { entry: { save: message['save'], fresh: message['fresh'] === true }, awaySince: null });
          return;
        case 'copy_command': {
          const guest: Guest | undefined = guests.get(id);
          const seq: number | null = readSeq(message['seq']);
          if (guest === undefined || guest.hero === null || guest.entry !== null || seq === null) return;
          const command: Command | null = readGuestCommand(message['command']);
          guest.ack = seq;
          if (command !== null && guest.commands.length < SHARED_WORLD.heldCommands) guest.commands.push({ ...command, by: guest.hero });
          return;
        }
        case 'copy_leave': {
          const guest: Guest | undefined = guests.get(id);
          if (guest !== undefined) guest.awaySince = Number.NEGATIVE_INFINITY;
          post(id, { type: 'copy_left', reason: 'left' });
          return;
        }
        default:
          return;
      }
    },
    away(id: string, away: boolean): void {
      const guest: Guest | undefined = guests.get(id);
      if (guest === undefined) return;
      if (!away) guest.awaySince = null;
      else guest.awaySince ??= clock();
    },
    gone(id: string): void {
      const guest: Guest | undefined = guests.get(id);
      if (guest !== undefined) guest.awaySince = Number.NEGATIVE_INFINITY;
    },
    commands(world: World, own: readonly Command[]): Command[] {
      for (const guest of guests.values()) {
        if (guest.awaySince !== null && clock() - guest.awaySince > SHARED_WORLD.awayMs) {
          letGo(world, guest);
          guests.delete(guest.id);
        } else if (guest.entry !== null && open(world)) letIn(world, guest, guest.entry);
      }
      const allowed: readonly Command[] = world.party === null ? own : own.filter((command: Command): boolean => {
        const hint: string | null = command.type === 'travel' ? shutWay(world, command.exit) : null;
        if (hint !== null && command.type === 'travel') shut.push({ type: 'exit_locked', exit: command.exit, hint });
        return hint === null;
      });
      return [...allowed, ...inside().flatMap((guest: Guest): Command[] => guest.commands.splice(0, guest.commands.length))];
    },
    stepped(world: World, events: readonly WorldEvent[]): WorldEvent[] {
      for (const guest of inside()) if (guest.awaySince === null) guest.events.push(...events);
      const now: number = clock();
      if (now - sentAt >= SHARED_WORLD.sendMs || changedZone(events)) {
        sentAt = now;
        send(world);
      }
      const first: number = world.player.id;
      return [...events.filter((event: WorldEvent): boolean => seenBy(event, first, first)), ...shut.splice(0, shut.length)];
    },
    close(world: World): void {
      for (const guest of guests.values()) {
        letGo(world, guest);
        post(guest.id, { type: 'copy_left', reason: 'closed' });
      }
      guests.clear();
      endParty(world);
    },
  };
}
