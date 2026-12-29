import type { Fields } from '../../sim/content/read.ts';
import { isFields } from '../../sim/content/read.ts';

export const ROOM_SIZE: number = 4;

export interface Friend extends Fields {
  readonly id: string;
  readonly name: string;
  readonly isMe: boolean;
  readonly away: boolean;
}

export interface Room {
  readonly link: string;
  readonly me: Friend;
  readonly players: readonly Friend[];
  readonly isHost: boolean;
  readonly shared: Fields;
  set(values: Readonly<Record<string, string | number | null>>): void;
  share(values: Readonly<Record<string, string | null>>): void;
  send(name: string, data: unknown, to: string): void;
  on(event: string, listener: (...values: readonly unknown[]) => void): () => void;
  leave(): void;
}

export interface Rooms {
  withFriends(options: { readonly maxPlayers: number; readonly runHidden: boolean }, run: (room: Room) => void, failed?: (error: unknown) => void): void;
  invite(): boolean;
}

function isRooms(value: unknown): value is Rooms {
  return isFields(value) && typeof value['withFriends'] === 'function' && typeof value['invite'] === 'function';
}

export function findRooms(page: object): Rooms | null {
  const found: unknown = Reflect.get(page, 'DevsListened');
  return isRooms(found) ? found : null;
}

export function isFriend(value: unknown): value is Friend {
  return isFields(value) && typeof value['id'] === 'string' && typeof value['name'] === 'string';
}

export interface Standing {
  readonly ready: string | null;
  readonly zone: string | null;
  readonly level: number | null;
  readonly hero: number | null;
}

function whole(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function standingOf(friend: Friend): Standing {
  const ready: unknown = friend['ready'];
  const zone: unknown = friend['zone'];
  return {
    ready: typeof ready === 'string' && ready !== '' ? ready : null,
    zone: typeof zone === 'string' ? zone : null,
    level: whole(friend['level']),
    hero: whole(friend['hero']),
  };
}
