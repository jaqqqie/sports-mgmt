const cleanups: Array<() => void> = [];

/** Undo what `renderApp` installed (spies, globals) after the test. */
export function onCleanup(fn: () => void): void {
  cleanups.push(fn);
}

export function runCleanups(): void {
  while (cleanups.length) cleanups.pop()?.();
}
