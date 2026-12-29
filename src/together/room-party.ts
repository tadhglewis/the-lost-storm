import type { PartyFlow } from '../party/party-flow.ts';
import type { PartyState } from '../party/party-model.ts';
import { NO_PARTY } from '../party/party-model.ts';
import type { PartyMember } from '../party/party-protocol.ts';
import type { Friend, Room, Standing } from './room.ts';
import { standingOf } from './room.ts';

const ROOM_PARTY = {
  nameChars: 24,
} as const;

export interface RoomPartyDeps {
  readonly room: () => Room | null;
  readonly owner: () => string | null;
  readonly leave: () => void;
  readonly share: () => void;
}

function calledIn(friend: Friend, friends: readonly Friend[]): string {
  const name: string = friend.name.slice(0, ROOM_PARTY.nameChars);
  const before: number = friends.slice(0, friends.indexOf(friend)).filter((other: Friend): boolean => other.name.slice(0, ROOM_PARTY.nameChars) === name).length;
  return before === 0 ? name : `${name} (${String(before + 1)})`;
}

function memberOf(friend: Friend, name: string, owner: string | null): PartyMember {
  const standing: Standing = standingOf(friend);
  return {
    name,
    leader: friend.id === owner,
    online: !friend.away,
    you: friend.isMe,
    zone: standing.zone,
    level: standing.level,
    hero: standing.hero,
  };
}

const no = (): boolean => false;
const silent = (): (() => void) => (): void => undefined;

export function createRoomParty(deps: RoomPartyDeps): PartyFlow {
  let shown: { readonly text: string; readonly state: PartyState } = { text: '', state: NO_PARTY };
  return {
    state(): PartyState {
      const room: Room | null = deps.room();
      const members: readonly PartyMember[] = room === null ? [] : room.players.map((friend: Friend): PartyMember => memberOf(friend, calledIn(friend, room.players), deps.owner()));
      const text: string = JSON.stringify(members);
      if (text !== shown.text) shown = { text, state: members.length < 2 ? NO_PARTY : { ...NO_PARTY, members } };
      return shown.state;
    },
    available: (): boolean => deps.room() !== null,
    finder: no,
    open: no,
    find: no,
    join: no,
    invite: no,
    answer: no,
    leave(): boolean {
      deps.leave();
      return true;
    },
    share: deps.share,
    kick: no,
    lead: no,
    say: no,
    where: (): void => undefined,
    expire: (): void => undefined,
    subscribe: silent,
    onNote: silent,
  };
}
