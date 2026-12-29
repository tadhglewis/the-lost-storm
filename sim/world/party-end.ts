import { leaveParty } from './party-join.ts';
import type { World } from './types.ts';

export function endParty(world: World): void {
  if (world.party === null) return;
  for (const hero of world.heroes.slice()) leaveParty(world, hero.id);
  world.party = null;
}
