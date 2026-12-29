import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Command } from '../../sim/world/command-types.ts';
import { readGuestCommand } from './guest-command.ts';

void test('a guest may do what a hero in a party does', (): void => {
  const commands: readonly Command[] = [
    { type: 'stop' },
    { type: 'move', held: true, dest: { x: 1, z: 2 } },
    { type: 'pickup', groundId: 4 },
    { type: 'respawn', choice: 'checkpoint' },
    { type: 'skill', slot: 0, aim: { x: 1, z: 2 }, targetId: null },
    { type: 'hold', slot: 1, down: false },
    { type: 'steer', aim: { x: 0, z: 0 } },
    { type: 'flask', slot: 0 },
    { type: 'sort_inventory' },
    { type: 'arrange', from: 1, to: 2 },
    { type: 'equip', inventoryIndex: 3 },
    { type: 'unequip', slot: 'weapon' },
    { type: 'company_gear', member: 0, uid: 5, action: 'wear' },
    { type: 'slot', slot: 2, skill: null },
    { type: 'allocate', node: 'heavy_hands' },
    { type: 'respec' },
    { type: 'choose_change', skill: 'cleave', becomes: '' },
  ];
  for (const command of commands) assert.deepEqual(readGuestCommand(JSON.parse(JSON.stringify(command))), command);
});

void test('anything else from a guest is refused', (): void => {
  const refused: readonly unknown[] = [null, 7, {}, { type: 'spawn', monster: 'mended', count: 99 }, { type: 'travel', exit: 'west_gate' }, { type: 'move', held: true, dest: { x: 'a', z: 0 } }, { type: 'move', held: true, dest: { x: 1e9, z: 0 } }, { type: 'skill', slot: -1, aim: { x: 0, z: 0 }, targetId: null }, { type: 'unequip', slot: 'constructor' }];
  for (const command of refused) assert.equal(readGuestCommand(command), null);
});
