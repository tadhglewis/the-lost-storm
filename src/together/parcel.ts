import { isFields } from '../../sim/content/read.ts';

export const PARCEL = {
  partChars: 48_000,
  parts: 40,
  squeezeFrom: 1200,
} as const;

export interface ParcelPart {
  readonly of: number;
  readonly at: number;
  readonly text: string;
}

async function through(bytes: Uint8Array<ArrayBuffer>, change: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(change)).arrayBuffer());
}

function toText(bytes: Uint8Array): string {
  let text: string = '';
  const step: number = 0x80_00;
  for (let at: number = 0; at < bytes.length; at += step) text += String.fromCharCode(...bytes.subarray(at, at + step));
  return btoa(text);
}

function toBytes(text: string): Uint8Array<ArrayBuffer> {
  const raw: string = atob(text);
  const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(raw.length);
  for (let at: number = 0; at < raw.length; at += 1) bytes[at] = raw.charCodeAt(at);
  return bytes;
}

export async function wrap(text: string): Promise<ParcelPart[]> {
  const squeezed: boolean = text.length >= PARCEL.squeezeFrom && typeof CompressionStream !== 'undefined';
  const whole: string = squeezed ? `z${toText(await through(new TextEncoder().encode(text), new CompressionStream('deflate')))}` : `t${text}`;
  const of: number = Math.ceil(whole.length / PARCEL.partChars);
  return Array.from({ length: of }, (_: unknown, at: number): ParcelPart => ({ of, at, text: whole.slice(at * PARCEL.partChars, (at + 1) * PARCEL.partChars) }));
}

function readPart(value: unknown): ParcelPart | null {
  if (!isFields(value)) return null;
  const { of, at, text } = value;
  if (typeof of !== 'number' || typeof at !== 'number' || typeof text !== 'string') return null;
  return Number.isSafeInteger(of) && of > 0 && of <= PARCEL.parts && Number.isSafeInteger(at) && at >= 0 && at < of && text.length <= PARCEL.partChars ? { of, at, text } : null;
}

export type Unwrap = (part: unknown) => void;

export function createUnwrap(heard: (text: string) => void): Unwrap {
  let held: string[] = [];
  let line: Promise<void> = Promise.resolve();
  const open = async (whole: string): Promise<void> => {
    try {
      heard(whole.startsWith('z') ? new TextDecoder().decode(await through(toBytes(whole.slice(1)), new DecompressionStream('deflate'))) : whole.slice(1));
    } catch {
      return;
    }
  };
  return (value: unknown): void => {
    const part: ParcelPart | null = readPart(value);
    if (part === null || part.at !== held.length) {
      held = [];
      if (part === null || part.at !== 0) return;
    }
    held.push(part.text);
    if (held.length < part.of) return;
    const whole: string = held.join('');
    held = [];
    line = line.then((): Promise<void> => open(whole));
  };
}

export type Post = (text: string) => void;

export function createPost(send: (part: ParcelPart) => void): Post {
  let line: Promise<void> = Promise.resolve();
  const post = async (text: string): Promise<void> => {
    try {
      for (const part of await wrap(text)) send(part);
    } catch {
      return;
    }
  };
  return (text: string): void => {
    line = line.then((): Promise<void> => post(text));
  };
}
