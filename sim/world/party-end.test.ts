import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldIn } from '../../test/support.ts';
import { loadContent } from '../content/content.ts';
import { endParty } from './party-end.ts';
import { joinParty } from './party-join.ts';
import type { World } from './types.ts';

void test('a party that ends leaves the first hero alone in a world without a party', (): void => {
  const world: World = worldIn(loadContent(), 'hideout', 3);
  joinParty(world, null, world.player.pos);
  joinParty(world, null, world.player.pos);
  endParty(world);
  assert.equal(world.party, null);
  assert.deepEqual(world.heroes, [world.player]);
});
