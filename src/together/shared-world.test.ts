import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldIn } from '../../test/support.ts';
import { loadContent } from '../../sim/content/content.ts';
import { isFields } from '../../sim/content/read.ts';
import type { Content } from '../../sim/content/types.ts';
import type { CopyServerFrame } from '../../sim/copy/protocol.ts';
import { readCopyServerFrame } from '../../sim/copy/protocol.ts';
import { toSave } from '../../sim/save.ts';
import type { SaveData } from '../../sim/save.ts';
import { stepWorld } from '../../sim/world/step.ts';
import type { ItemInstance, World, WorldEvent } from '../../sim/world/types.ts';
import type { CopyPlay } from '../copy/copy-play.ts';
import { createCopyPlay } from '../copy/copy-play.ts';
import { guestSave } from './guest-save.ts';
import type { SharedWorld } from './shared-world.ts';
import { createSharedWorld, SHARED_WORLD } from './shared-world.ts';

const STEP: number = 1 / 30;
const content: Content = loadContent();

interface Party {
  readonly host: World;
  readonly home: World;
  readonly play: CopyPlay;
  readonly shared: SharedWorld;
  readonly base: SaveData;
  readonly left: string[];
  readonly tick: (times: number) => WorldEvent[];
  readonly say: (message: object) => void;
}

function wire(frame: unknown): CopyServerFrame {
  const parsed: unknown = JSON.parse(JSON.stringify(frame));
  assert.ok(isFields(parsed));
  const read: CopyServerFrame | null = readCopyServerFrame(parsed);
  assert.ok(read !== null, 'the frame reads');
  return read;
}

function party(): Party {
  const host: World = worldIn(content, 'under_hall', 5);
  const home: World = worldIn(content, 'hideout', 9);
  home.player.gold = 77;
  host.wake = null;
  const base: SaveData = toSave(home);
  const play: CopyPlay = createCopyPlay(home);
  const mail: CopyServerFrame[] = [];
  const left: string[] = [];
  let now: number = 0;
  const shared: SharedWorld = createSharedWorld({
    content,
    clock: (): number => now,
    post: (_guest: string, frame: CopyServerFrame): void => {
      if (frame.type === 'copy_left') left.push(frame.reason);
      mail.push(wire(frame));
    },
  });
  return {
    host,
    home,
    play,
    shared,
    base,
    left,
    tick(times: number): WorldEvent[] {
      const seen: WorldEvent[] = [];
      for (let at: number = 0; at < times; at += 1) {
        now += STEP * 1000;
        const events: WorldEvent[] = stepWorld(host, shared.commands(host, []), STEP, { now: Date.now(), loot: {} });
        seen.push(...shared.stepped(host, events));
        const step = play.apply(mail.splice(0, mail.length), now);
        assert.equal(step.broken, false, 'the guest follows');
      }
      return seen;
    },
    say: (message: object): void => shared.hear('bob', JSON.parse(JSON.stringify(message))),
  };
}

void test('a guest joins beside the host, walks, and takes gold and experience home', (): void => {
  const { host, home, base, shared, tick, say } = party();
  say({ type: 'copy_enter', save: base, fresh: true });
  tick(4);
  const hero: number | null = shared.heroOf('bob');
  assert.equal(host.heroes.length, 2);
  assert.equal(home.player.id, hero);
  assert.equal(home.zone.id, 'under_hall');
  assert.equal(home.heroes.length, 2);
  const start = { ...home.player.pos };
  say({ type: 'copy_command', seq: 1, command: { type: 'walk', held: true, dest: { x: host.player.pos.x + 6, z: host.player.pos.z } } });
  tick(30);
  assert.ok(Math.hypot(home.player.pos.x - start.x, home.player.pos.z - start.z) > 0.5, 'the guest moved');
  const inHost = host.heroes[1];
  assert.ok(inHost !== undefined);
  inHost.gold += 23;
  inHost.xp += 5;
  tick(4);
  const saved: SaveData = guestSave(home, base);
  assert.equal(saved.gold, 100);
  assert.equal(saved.xp, base.xp + 5);
  assert.equal(saved.zone, 'hideout');
  assert.ok(saved.visited.includes('under_hall'));
});

function firstItem(save: SaveData): ItemInstance {
  const found: ItemInstance | undefined = [...save.inventory, ...Object.values(save.equipped)].find((entry: ItemInstance | null): entry is ItemInstance => entry !== null);
  assert.ok(found !== undefined, 'a hero starts with something');
  return found;
}

function carriedUids(heroes: World['heroes']): number[] {
  return heroes.flatMap((hero): number[] => [...hero.inventory, ...Object.values(hero.equipped)].flatMap((entry: ItemInstance | null): number[] => (entry === null ? [] : [entry.uid])));
}

void test('no two items share a number, neither in the shared world nor in what a guest takes home', (): void => {
  const { host, home, base, tick, say } = party();
  const stashed: SaveData = { ...base, stash: [{ ...firstItem(base), uid: base.nextItemUid + 1 }, ...base.stash.slice(1)] };
  say({ type: 'copy_enter', save: stashed, fresh: true });
  tick(4);
  const all: number[] = carriedUids(host.heroes);
  assert.equal(new Set<number>(all).size, all.length);
  const saved: SaveData = guestSave(home, stashed);
  const kept: number[] = [...saved.inventory, ...Object.values(saved.equipped), ...saved.stash].flatMap((entry: ItemInstance | null): number[] => (entry === null ? [] : [entry.uid]));
  assert.equal(new Set<number>(kept).size, kept.length);
  assert.ok(saved.nextItemUid > Math.max(...kept));
});

void test('the world is a world for one again after the last guest leaves', (): void => {
  const { host, base, left, shared, tick, say } = party();
  say({ type: 'copy_enter', save: base, fresh: true });
  tick(2);
  say({ type: 'copy_leave' });
  tick(2);
  assert.deepEqual(left, ['left']);
  assert.equal(host.party, null);
  assert.equal(host.heroes.length, 1);
  assert.equal(shared.hosting(), false);
});

void test('a guest whose connection drops waits for a while, and comes back as the same hero', (): void => {
  const { host, base, shared, tick, say } = party();
  say({ type: 'copy_enter', save: base, fresh: true });
  tick(2);
  const hero: number | null = shared.heroOf('bob');
  shared.away('bob', true);
  tick(30);
  shared.away('bob', false);
  say({ type: 'copy_enter', save: base, fresh: false });
  tick(2);
  assert.equal(shared.heroOf('bob'), hero);
  shared.away('bob', true);
  tick(Math.ceil(SHARED_WORLD.awayMs / 1000 / STEP) + 2);
  assert.equal(host.party, null);
});

void test('a save that cannot be read is refused', (): void => {
  const { host, left, tick, say } = party();
  say({ type: 'copy_enter', save: { version: 'x' }, fresh: true });
  tick(1);
  assert.deepEqual(left, ['refused']);
  assert.equal(host.party, null);
});
