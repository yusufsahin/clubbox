/** Pure helpers for Agora lifecycle hygiene (24.6). */

/** Resolve with `value` if `promise` does not settle within `ms`. */
export function raceWithTimeout<T>(promise: Promise<T>, ms: number, value: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(value), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Serialize async work so a second call waits for the first (join-while-joined → await leave).
 * Errors from one run do not block the next.
 */
export class ExclusiveAsync {
  private chain: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

export const AGORA_LEAVE_QUIT_CAP_MS = 2000;
