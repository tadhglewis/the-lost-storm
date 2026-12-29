import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPost, createUnwrap, PARCEL, wrap } from './parcel.ts';
import type { ParcelPart } from './parcel.ts';

async function until(done: () => boolean, turns: number = 400): Promise<void> {
  if (done() || turns === 0) return;
  await new Promise<void>((resolve: () => void): void => void setTimeout(resolve, 5));
  await until(done, turns - 1);
}

void test('texts arrive whole and in order, large ones in parts', async (): Promise<void> => {
  const heard: string[] = [];
  const parts: ParcelPart[] = [];
  const post = createPost((part: ParcelPart): void => void parts.push(part));
  const noise: string = Array.from({ length: 60_000 }, (_: unknown, at: number): string => (((at + 1) * 2_654_435_761) % 4_294_967_296).toString(36)).join('');
  const texts: readonly string[] = ['first', noise, 'é ✓ last'];
  for (const text of texts) post(text);
  await until((): boolean => parts.at(-1)?.text === 'té ✓ last');
  assert.ok(parts.length > texts.length, 'the large text needs more than one part');
  assert.ok(parts.every((part: ParcelPart): boolean => part.text.length <= PARCEL.partChars));
  const unwrap = createUnwrap((text: string): void => void heard.push(text));
  for (const part of parts) unwrap(JSON.parse(JSON.stringify(part)));
  await until((): boolean => heard.length === texts.length);
  assert.deepEqual(heard, texts);
});

void test('a parcel with a lost part or nonsense in it is left out', async (): Promise<void> => {
  const heard: string[] = [];
  const unwrap = createUnwrap((text: string): void => void heard.push(text));
  unwrap({ of: 3, at: 0, text: 'tone' });
  unwrap({ of: 3, at: 2, text: 'three' });
  unwrap(null);
  unwrap({ of: 1, at: 0, text: 'z%%%' });
  for (const part of await wrap('fine')) unwrap(part);
  await until((): boolean => heard.length > 0);
  assert.deepEqual(heard, ['fine']);
});
