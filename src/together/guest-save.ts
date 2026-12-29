import type { Companion } from '../../sim/company.ts';
import type { ItemSlot } from '../../sim/content/wear-types.ts';
import { ITEM_SLOTS } from '../../sim/content/wear-types.ts';
import { emptyEquipment } from '../../sim/items.ts';
import type { SaveData } from '../../sim/save.ts';
import { memberSave } from '../../sim/save.ts';
import type { Equipment, ItemInstance, World } from '../../sim/world/types.ts';

type Place = ItemInstance | null;
type Change = (item: ItemInstance) => ItemInstance;

function changedGear(gear: Equipment, change: Change): Equipment {
  const next: Equipment = emptyEquipment();
  for (const slot of ITEM_SLOTS) {
    const item: Place = gear[slot];
    next[slot] = item === null ? null : change(item);
  }
  return next;
}

function rearmed(member: Companion, change: Change): Companion {
  return { ...member, gear: changedGear(member.gear, change) };
}

function withCarried(save: SaveData, change: Change): SaveData {
  return {
    ...save,
    inventory: save.inventory.map((item: Place): Place => (item === null ? null : change(item))),
    equipped: changedGear(save.equipped, change),
    company: save.company.map((member: Companion): Companion => rearmed(member, change)),
  };
}

export function arrivingSave(world: World, save: SaveData): SaveData {
  let uid: number = Math.max(world.nextItemUid, save.nextItemUid);
  const arriving: SaveData = withCarried(save, (item: ItemInstance): ItemInstance => {
    uid += 1;
    return { ...item, uid };
  });
  return { ...arriving, nextItemUid: uid + 1 };
}

function restingUids(save: SaveData): Set<number> {
  const vendors: Place[] = Object.values(save.vendors).flatMap((vendor): Place[] => vendor.stock.concat(vendor.buyback));
  return new Set<number>([...save.stash, ...save.satchel, ...save.spilled, ...vendors].flatMap((item: Place): number[] => (item === null ? [] : [item.uid])));
}

export function guestSave(world: World, base: SaveData): SaveData {
  const save: SaveData = memberSave(world, world.player, base);
  const taken: Set<number> = restingUids(save);
  let next: number = Math.max(save.nextItemUid, ...taken) + 1;
  const settled: SaveData = withCarried(save, (item: ItemInstance): ItemInstance => {
    const uid: number = taken.has(item.uid) ? next : item.uid;
    if (uid === next) next += 1;
    taken.add(uid);
    return uid === item.uid ? item : { ...item, uid };
  });
  return { ...settled, nextItemUid: next };
}

export function wornKey(worn: Equipment): string {
  return ITEM_SLOTS.map((slot: ItemSlot): string => worn[slot]?.base ?? '').join('|');
}
