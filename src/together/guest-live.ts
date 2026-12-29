import type { Fields } from '../../sim/content/read.ts';
import { isFields } from '../../sim/content/read.ts';
import type { CopyLeft, CopyServerFrame } from '../../sim/copy/protocol.ts';
import { readCopyServerFrame } from '../../sim/copy/protocol.ts';
import type { SaveData } from '../../sim/save.ts';
import type { Live, LiveEvent } from '../backend/live.ts';

export interface GuestLiveDeps {
  readonly session: () => string | null;
  readonly awaited: () => boolean;
  readonly save: () => SaveData | null;
  readonly post: (text: string) => void;
}

export interface GuestLive {
  readonly live: Pick<Live, 'canCopy' | 'copy' | 'subscribe'>;
  entered(): string | null;
  heard(text: string): void;
  again(): void;
  end(reason: CopyLeft): void;
}

export function createGuestLive(deps: GuestLiveDeps): GuestLive {
  const listeners: Set<(event: LiveEvent) => void> = new Set<(event: LiveEvent) => void>();
  const visited: Set<string> = new Set<string>();
  let entered: string | null = null;
  const tell = (event: LiveEvent): void => {
    for (const listener of listeners) listener(event);
  };
  const enter = (session: string): boolean => {
    const save: SaveData | null = deps.save();
    if (save === null) return false;
    deps.post(JSON.stringify({ type: 'copy_enter', save, fresh: !visited.has(session) }));
    visited.add(session);
    entered = session;
    return true;
  };
  return {
    live: {
      canCopy: (): boolean => deps.session() !== null,
      copy(text: string): boolean {
        const session: string | null = deps.session();
        const message: unknown = JSON.parse(text);
        if (!isFields(message)) return false;
        if (session === null) {
          entered = null;
          return deps.awaited() && message['type'] === 'copy_enter';
        }
        switch (message['type']) {
          case 'copy_enter':
            return enter(session);
          case 'copy_command':
            deps.post(text);
            return true;
          case 'copy_leave':
            deps.post(text);
            return false;
          default:
            return true;
        }
      },
      subscribe: (listener: (event: LiveEvent) => void): (() => void) => {
        listeners.add(listener);
        return (): void => void listeners.delete(listener);
      },
    },
    entered: (): string | null => entered,
    heard(text: string): void {
      const message: unknown = JSON.parse(text);
      const source: Fields | null = isFields(message) ? message : null;
      const frame: CopyServerFrame | null = source === null ? null : readCopyServerFrame(source);
      if (frame !== null) tell({ type: 'copy', frame, bytes: text.length });
    },
    again: (): void => tell({ type: 'welcome', you: '', chat: [] }),
    end: (reason: CopyLeft): void => tell({ type: 'copy', frame: { type: 'copy_left', reason } }),
  };
}
