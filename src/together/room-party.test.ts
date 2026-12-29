import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PartyFlow } from '../party/party-flow.ts';
import type { PartyMember } from '../party/party-protocol.ts';
import type { Friend, Room } from './room.ts';
import { createRoomParty } from './room-party.ts';

const nothing = (): void => undefined;

function friend(id: string, name: string, isMe: boolean = false): Friend {
  return { id, name, isMe, away: false, ready: 'yes', zone: 'hideout', level: 4, hero: 1 };
}

function roomOf(me: Friend, players: readonly Friend[]): Room {
  return { link: '', me, players, isHost: true, shared: {}, set: nothing, share: nothing, send: nothing, on: (): (() => void) => nothing, leave: nothing };
}

function partyOf(players: readonly Friend[]): PartyFlow {
  const [me] = players;
  assert.ok(me !== undefined);
  return createRoomParty({ room: (): Room => roomOf(me, players), owner: (): string => me.id, leave: nothing, share: nothing });
}

void test('friends with the same name each keep a row of their own', (): void => {
  const party: PartyFlow = partyOf([friend('a', 'Sam', true), friend('b', 'Sam'), friend('c', 'Sam')]);
  assert.deepEqual(party.state().members.map((member: PartyMember): string => member.name), ['Sam', 'Sam (2)', 'Sam (3)']);
  assert.equal(party.state(), party.state(), 'the state only changes when the party does');
});

void test('a room with nobody else in it is not a party', (): void => {
  assert.equal(partyOf([friend('a', 'Sam', true)]).state().members.length, 0);
});
