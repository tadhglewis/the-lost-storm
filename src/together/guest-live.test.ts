import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldIn } from '../../test/support.ts';
import { loadContent } from '../../sim/content/content.ts';
import type { SaveData } from '../../sim/save.ts';
import { toSave } from '../../sim/save.ts';
import type { LiveEvent } from '../backend/live.ts';
import type { GuestLive } from './guest-live.ts';
import { createGuestLive } from './guest-live.ts';

const save: SaveData = toSave(worldIn(loadContent(), 'hideout', 3));
const enter: string = JSON.stringify({ type: 'copy_enter' });

interface Rig {
  readonly guest: GuestLive;
  readonly posted: string[];
  readonly told: LiveEvent[];
  readonly host: { session: string | null; here: boolean };
}

function rig(): Rig {
  const posted: string[] = [];
  const told: LiveEvent[] = [];
  const host: Rig['host'] = { session: 'first', here: true };
  const guest: GuestLive = createGuestLive({ session: (): string | null => host.session, awaited: (): boolean => host.here, save: (): SaveData => save, post: (text: string): void => void posted.push(text) });
  guest.live.subscribe((event: LiveEvent): void => void told.push(event));
  return { guest, posted, told, host };
}

void test('a guest waits when the host drops out, and enters again once they are back', (): void => {
  const { guest, posted, host } = rig();
  assert.equal(guest.live.copy(enter), true);
  assert.equal(guest.entered(), 'first');
  host.session = null;
  assert.equal(guest.live.copy(enter), true, 'the guest stays');
  assert.equal(guest.entered(), null, 'and still has to enter');
  assert.equal(posted.length, 1, 'nothing is sent to a host who is away');
  host.session = 'first';
  assert.equal(guest.live.copy(enter), true);
  assert.equal(guest.entered(), 'first');
  assert.equal(posted.length, 2);
});

void test('a guest goes home when the host is gone for good', (): void => {
  const { guest, told, host } = rig();
  host.session = null;
  host.here = false;
  assert.equal(guest.live.copy(enter), false);
  guest.end('left');
  assert.deepEqual(told, [{ type: 'copy', frame: { type: 'copy_left', reason: 'left' } }]);
});
