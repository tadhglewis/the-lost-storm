const HIDDEN_FRAMES = {
  everyMs: 33,
} as const;

export interface HiddenFrames {
  keep(wanted: boolean): void;
}

export function createHiddenFrames(frame: () => void): HiddenFrames {
  let worker: Worker | null = null;
  const start = (): Worker => {
    const address: string = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${String(HIDDEN_FRAMES.everyMs)})`], { type: 'text/javascript' }));
    const made: Worker = new Worker(address);
    URL.revokeObjectURL(address);
    made.addEventListener('message', (): void => {
      if (document.hidden) frame();
    });
    return made;
  };
  return {
    keep(wanted: boolean): void {
      if (wanted === (worker !== null)) return;
      worker?.terminate();
      worker = wanted ? start() : null;
    },
  };
}
