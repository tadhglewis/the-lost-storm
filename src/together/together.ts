import { t } from '../../sim/text/translate.ts';
import type { Content } from '../../sim/content/types.ts';
import type { CopyServerFrame } from '../../sim/copy/protocol.ts';
import type { SaveData } from '../../sim/save.ts';
import { toSave } from '../../sim/save.ts';
import type { PlayerState, World } from '../../sim/world/types.ts';
import type { Timers } from '../backend/backend.ts';
import type { CopyFlow, CopyPhase, PartyCopy } from '../copy/copy-flow.ts';
import { createCopyFlow } from '../copy/copy-flow.ts';
import { startCopyGame } from '../copy/copy-game.ts';
import type { Hideout } from '../hideout/hideout.ts';
import type { SocialToasts, ToastTone } from '../hideout/social-toasts.ts';
import { createSocialToasts } from '../hideout/social-toasts.ts';
import type { Hud } from '../hud/hud-api.ts';
import type { MapCharacter } from '../minimap/marks.ts';
import type { WorldTag } from '../render/world-tag.ts';
import type { GuestLive } from './guest-live.ts';
import { createGuestLive } from './guest-live.ts';
import { guestSave, wornKey } from './guest-save.ts';
import type { HiddenFrames } from './hidden-frames.ts';
import { createHiddenFrames } from './hidden-frames.ts';
import type { NamePlates } from './name-plates.ts';
import { createNamePlates } from './name-plates.ts';
import type { ParcelPart, Post, Unwrap } from './parcel.ts';
import { createPost, createUnwrap } from './parcel.ts';
import type { Friend, Room, Rooms } from './room.ts';
import { isFriend, ROOM_SIZE, standingOf } from './room.ts';
import { createRoomParty } from './room-party.ts';
import type { SharedWorld } from './shared-world.ts';
import { createSharedWorld } from './shared-world.ts';

const TOGETHER = {
  toHost: 'to-host',
  toGuest: 'to-guest',
  saveMs: 5000,
  askMs: 8000,
  leaveMs: 400,
  waiting: 'host-away',
  waitingMs: 120_000,
} as const;

export interface TogetherParts {
  readonly rooms: Rooms;
  readonly content: Content;
  readonly hud: HTMLElement;
  readonly labels: HTMLElement;
  readonly screen: Pick<Hud, 'attachParty' | 'track'>;
  readonly timers: Timers;
  readonly keep: () => boolean;
  readonly store: (save: SaveData) => void;
  readonly reload: () => void;
  readonly loadWorn: (hero: PlayerState) => Promise<void>;
  readonly headRiseOf: (actorId: number, dt: number) => number;
  readonly hiddenFrame: () => void;
}

interface Line {
  readonly post: Post;
  readonly unwrap: Unwrap;
}

const clock = (): number => performance.now();

function withFriend(run: (friend: Friend) => void): (value: unknown) => void {
  return (value: unknown): void => {
    if (isFriend(value)) run(value);
  };
}

export function startTogether(parts: TogetherParts): Hideout {
  const session: string = crypto.randomUUID();
  let room: Room | null = null;
  let stops: (() => void)[] = [];
  let lines: Map<string, Line> = new Map<string, Line>();
  let world: World | null = null;
  let base: SaveData | null = null;
  let quiet: boolean = false;
  let visited: boolean = false;
  let waiting: boolean = false;
  let askAt: number = 0;
  let savedAt: number = 0;
  let step: number = 0;
  const worn: Map<number, string> = new Map<number, string>();

  const toasts: SocialToasts = createSocialToasts(parts.hud);
  parts.screen.track(toasts.element);
  const note = (tone: ToastTone, title: string): void => toasts.note({ tone, title });

  const ownerId = (): string | null => {
    const owner: unknown = room?.shared['owner'];
    return typeof owner === 'string' ? owner : null;
  };
  const owns = (): boolean => room !== null && ownerId() === room.me.id;
  const friendOf = (id: string | null): Friend | null => room?.players.find((friend: Friend): boolean => friend.id === id) ?? null;
  const host = (): Friend | null => (owns() ? null : friendOf(ownerId()));
  const hostSession = (): string | null => {
    const friend: Friend | null = host();
    return friend === null || friend.away ? null : standingOf(friend).ready;
  };

  const lineTo = (id: string): Line => {
    const known: Line | undefined = lines.get(id);
    if (known !== undefined) return known;
    const line: Line = {
      post: createPost((part: ParcelPart): void => {
        if (friendOf(id) !== null) room?.send(owns() ? TOGETHER.toGuest : TOGETHER.toHost, part, id);
      }),
      unwrap: createUnwrap((text: string): void => {
        if (owns()) shared.hear(id, JSON.parse(text));
        else if (id === ownerId()) guest.heard(text);
      }),
    };
    lines.set(id, line);
    return line;
  };

  const shared: SharedWorld = createSharedWorld({
    content: parts.content,
    clock,
    post: (id: string, frame: CopyServerFrame): void => lineTo(id).post(JSON.stringify(frame)),
  });
  const guest: GuestLive = createGuestLive({
    session: hostSession,
    awaited: (): boolean => host() !== null,
    save: (): SaveData | null => (visited ? currentSave() : base),
    post: (text: string): void => {
      const id: string | null = ownerId();
      if (id !== null) lineTo(id).post(text);
    },
  });
  const copy: CopyFlow = createCopyFlow({
    live: guest.live,
    inParty: (): boolean => host() !== null,
    save: (): Promise<boolean> => {
      const kept: boolean = world !== null && parts.keep();
      if (kept && world !== null) base = toSave(world);
      return Promise.resolve(kept);
    },
  });
  const game = startCopyGame({ flow: copy, reload: parts.reload, timers: parts.timers, clock });

  const visiting = (): boolean => {
    const phase: CopyPhase = copy.phase();
    return world !== null && base !== null && phase.kind === 'in' && world.player.id === phase.hero;
  };
  const currentSave = (): SaveData | null => (world === null || base === null ? null : guestSave(world, base));
  const storeVisit = (): void => {
    const save: SaveData | null = currentSave();
    if (save !== null) parts.store(save);
    savedAt = clock();
  };
  copy.subscribe((): void => {
    if (copy.phase().kind === 'left' && visited) storeVisit();
    visited = false;
  });
  copy.onNote((text: string): void => {
    if (!quiet) note('friend', text);
  });
  window.addEventListener('pagehide', (): void => {
    if (visiting()) storeVisit();
  });

  const forget = (): void => {
    for (const stop of stops) stop();
    stops = [];
    lines = new Map<string, Line>();
    room = null;
    if (waiting) toasts.dismiss(TOGETHER.waiting);
    waiting = false;
    frames.keep(false);
  };
  const finish = (text: string | null): void => {
    const last: Room | null = room;
    if (last === null) return;
    if (owns() && world !== null) shared.close(world);
    if (text !== null) note('friend', text);
    quiet = true;
    if (copy.phase().kind !== 'off') guest.end('left');
    quiet = false;
    parts.timers.after(TOGETHER.leaveMs, (): void => last.leave());
    forget();
  };
  const keepHosting = (): void => frames.keep(owns() && room !== null && room.players.length > 1);
  const claim = (): void => {
    if (room?.isHost === true && ownerId() === null) room.share({ owner: room.me.id });
  };
  const gone = (friend: Friend): void => {
    shared.gone(friend.id);
    lines.delete(friend.id);
    if (friend.id === ownerId()) finish(t('{name} left, so you are back in your own world.', { name: friend.name }));
    else note('friend', t('{name} left the party.', { name: friend.name }));
  };
  const receive = (part: unknown, from: unknown): void => {
    if (isFriend(from)) lineTo(from.id).unwrap(part);
  };

  const use = (next: Room): void => {
    if (room !== null) {
      if (owns() && world !== null) shared.close(world);
      if (copy.phase().kind !== 'off') guest.end('left');
      forget();
    }
    room = next;
    stops = [
      next.on(TOGETHER.toHost, receive),
      next.on(TOGETHER.toGuest, receive),
      next.on('host', claim),
      next.on('join', withFriend((friend: Friend): void => {
        keepHosting();
        note('friend', t('{name} joined the party.', { name: friend.name }));
      })),
      next.on('leave', withFriend(gone)),
      next.on('away', withFriend((friend: Friend): void => shared.away(friend.id, true))),
      next.on('back', withFriend((friend: Friend): void => shared.away(friend.id, false))),
      next.on('online', (): void => {
        if (copy.phase().kind === 'in') guest.again();
      }),
      next.on('end', (reason: unknown): void => finish(reason === 'left' ? null : t('The party disbanded.'))),
    ];
    claim();
  };

  const showWaiting = (): void => {
    const friend: Friend | null = host();
    const now: boolean = friend !== null && hostSession() === null;
    if (now === waiting) return;
    waiting = now;
    if (now) toasts.note({ key: TOGETHER.waiting, tone: 'friend', title: t('Waiting for {name}…', { name: friend?.name ?? '' }), ms: TOGETHER.waitingMs });
    else toasts.dismiss(TOGETHER.waiting);
  };
  const follow = (current: World, playing: boolean): void => {
    showWaiting();
    const ready: string | null = hostSession();
    const phase: CopyPhase = copy.phase();
    if (ready === null) return;
    if (phase.kind === 'off') {
      if (!playing || current.wake !== null || current.zone.duel !== null || clock() < askAt) return;
      askAt = clock() + TOGETHER.askMs;
      void copy.enter();
    } else if ((phase.kind === 'asking' || phase.kind === 'in') && ready !== guest.entered()) guest.again();
  };
  const dressOthers = (current: World): void => {
    for (const hero of current.heroes) {
      if (hero.id === current.player.id) continue;
      const key: string = `${current.zone.id} ${hero.hero} ${JSON.stringify(hero.appearance ?? null)} ${wornKey(hero.equipped)}`;
      if (worn.get(hero.id) === key) continue;
      worn.set(hero.id, key);
      void parts.loadWorn(hero).catch((): void => void worn.delete(hero.id));
    }
  };
  const nameOf = (hero: number): string | null => room?.players.find((friend: Friend): boolean => !friend.isMe && standingOf(friend).hero === hero)?.name ?? null;

  const frames: HiddenFrames = createHiddenFrames(parts.hiddenFrame);
  const plates: NamePlates = createNamePlates(parts.labels, parts.headRiseOf);
  const panelCopy: PartyCopy = {
    phase(): CopyPhase {
      return owns() && world !== null && shared.hosting() ? { kind: 'in', zone: world.zone.id, hero: world.player.id } : copy.phase();
    },
    available: (): boolean => false,
    enter: (): Promise<boolean> => copy.enter(),
    leave: (): void => copy.leave(),
    subscribe: (listener: () => void): (() => void) => copy.subscribe(listener),
    returns: false,
  };
  parts.screen.attachParty(
    createRoomParty({
      room: (): Room | null => room,
      owner: ownerId,
      leave: (): void => {
        if (copy.phase().kind === 'in') copy.leave();
        finish(t('You left the party.'));
      },
      share: (): void => void parts.rooms.invite(),
    }),
    panelCopy,
  );
  parts.rooms.withFriends({ maxPlayers: ROOM_SIZE }, use, (): void => note('warn', t('That party is over, or it is full.')));

  return {
    copy: game,
    shared,
    frame(dt: number, playing: boolean, current: World): void {
      world = current;
      step = dt;
      toasts.frame(Date.now());
      game.played(playing);
      if (room === null) return;
      keepHosting();
      if (!owns()) follow(current, playing);
      if (visiting()) {
        visited = true;
        if (clock() - savedAt > TOGETHER.saveMs) storeVisit();
      }
      if (playing) dressOthers(current);
      room.set({ ready: playing ? session : null, zone: current.zone.id, level: current.player.level, hero: owns() || visiting() ? current.player.id : null });
    },
    fxWorld: (current: World): World => current,
    playerAt: (): null => null,
    hoverPlayer: (): void => undefined,
    pressPlayer: (): boolean => false,
    characters: (): readonly MapCharacter[] =>
      (world?.heroes ?? []).flatMap((hero: PlayerState): MapCharacter[] => (hero.id === world?.player.id ? [] : [{ name: nameOf(hero.id) ?? '', x: hero.pos.x, z: hero.pos.z, party: true, alive: hero.alive }])),
    tags: (): readonly WorldTag[] => (world === null ? [] : plates.tags(world, nameOf, step)),
    drops: (): readonly never[] => [],
    dropAt: (): null => null,
    dropItem: (): boolean => false,
    pickupDrop: (): boolean => false,
    linkItem: (): boolean => false,
    supporterTier: (): null => null,
  };
}
