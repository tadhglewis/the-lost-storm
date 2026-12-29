import type { Fields } from '../../sim/content/read.ts';
import { isFields } from '../../sim/content/read.ts';
import type { ItemSlot } from '../../sim/content/wear-types.ts';
import { ITEM_SLOTS } from '../../sim/content/wear-types.ts';
import type { Vec2 } from '../../sim/math.ts';
import type { Command } from '../../sim/world/command-types.ts';

const GUEST_COMMAND = {
  reach: 100_000,
  index: 10_000,
  nameChars: 80,
} as const;

function spot(value: unknown): Vec2 | null {
  if (!isFields(value)) return null;
  const { x, z } = value;
  if (typeof x !== 'number' || typeof z !== 'number') return null;
  return Math.abs(x) <= GUEST_COMMAND.reach && Math.abs(z) <= GUEST_COMMAND.reach ? { x, z } : null;
}

function index(value: unknown, limit: number = GUEST_COMMAND.index): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= limit ? value : null;
}

function name(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && value.length <= GUEST_COMMAND.nameChars ? value : null;
}

function yes(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

export function readGuestCommand(value: unknown): Command | null {
  if (!isFields(value)) return null;
  return readMove(value) ?? readFight(value) ?? readBag(value) ?? readGrowth(value);
}

function readMove(value: Fields): Command | null {
  const { type } = value;
  switch (type) {
    case 'stop':
      return { type };
    case 'move':
    case 'walk': {
      const held: boolean | null = yes(value['held']);
      const dest: Vec2 | null = spot(value['dest']);
      return held === null || dest === null ? null : { type, held, dest };
    }
    case 'pickup': {
      const groundId: number | null = index(value['groundId'], Number.MAX_SAFE_INTEGER);
      return groundId === null ? null : { type, groundId };
    }
    case 'respawn': {
      const { choice } = value;
      return choice === 'checkpoint' || choice === 'town' ? { type, choice } : null;
    }
    default:
      return null;
  }
}

function readFight(value: Fields): Command | null {
  const { type } = value;
  const slot: number | null = index(value['slot']);
  switch (type) {
    case 'skill': {
      const aim: Vec2 | null = spot(value['aim']);
      const targetId: number | null = index(value['targetId'], Number.MAX_SAFE_INTEGER);
      return slot === null || aim === null || (targetId === null && value['targetId'] !== null) ? null : { type, slot, aim, targetId };
    }
    case 'hold': {
      const down: boolean | null = yes(value['down']);
      return slot === null || down === null ? null : { type, slot, down };
    }
    case 'steer': {
      const aim: Vec2 | null = spot(value['aim']);
      return aim === null ? null : { type, aim };
    }
    case 'flask':
      return slot === null ? null : { type, slot };
    default:
      return null;
  }
}

function readBag(value: Fields): Command | null {
  const { type } = value;
  switch (type) {
    case 'sort_inventory':
      return { type };
    case 'arrange': {
      const from: number | null = index(value['from']);
      const to: number | null = index(value['to']);
      return from === null || to === null ? null : { type, from, to };
    }
    case 'equip':
    case 'drop': {
      const inventoryIndex: number | null = index(value['inventoryIndex']);
      return inventoryIndex === null ? null : { type, inventoryIndex };
    }
    case 'unequip': {
      const slot: ItemSlot | undefined = ITEM_SLOTS.find((entry: ItemSlot): boolean => entry === value['slot']);
      return slot === undefined ? null : { type, slot };
    }
    case 'company_gear': {
      const member: number | null = index(value['member']);
      const uid: number | null = index(value['uid'], Number.MAX_SAFE_INTEGER);
      const { action } = value;
      return member === null || uid === null || (action !== 'wear' && action !== 'return') ? null : { type, member, uid, action };
    }
    default:
      return null;
  }
}

function readGrowth(value: Fields): Command | null {
  const { type } = value;
  switch (type) {
    case 'slot': {
      const slot: number | null = index(value['slot']);
      const skill: string | null = name(value['skill']);
      return slot === null || (skill === null && value['skill'] !== null) ? null : { type, slot, skill };
    }
    case 'allocate':
    case 'refund': {
      const node: string | null = name(value['node']);
      return node === null ? null : { type, node };
    }
    case 'respec':
      return { type };
    case 'choose_change': {
      const skill: string | null = name(value['skill']);
      const becomes: string | null = typeof value['becomes'] === 'string' && value['becomes'].length <= GUEST_COMMAND.nameChars ? value['becomes'] : null;
      return skill === null || becomes === null ? null : { type, skill, becomes };
    }
    default:
      return null;
  }
}
