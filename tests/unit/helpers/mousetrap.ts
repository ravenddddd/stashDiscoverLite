/**
 * The host's Mousetrap, faked: records the handlers each key holds.
 *
 * The plugin reaches Mousetrap through `PluginApi.libraries`, which jsdom does
 * not provide. This fake lets a test assert how many bindings a key carries,
 * invoke them the way the host would, and confirm an unmount removes only its
 * own handler.
 */
type Handler = (event: KeyboardEvent) => void;

const keys = new Map<string, Set<Handler>>();

export const mousetrap = {
  bind(key: string, handler: Handler): void {
    if (!keys.has(key)) keys.set(key, new Set());
    keys.get(key)?.add(handler);
  },
  unbind(key: string, handler?: Handler): void {
    const set = keys.get(key);
    if (!set) return;
    if (handler) set.delete(handler);
    else set.clear();
  },
};

export function installMousetrap(): void {
  const target = window as unknown as {
    PluginApi?: { libraries?: Record<string, unknown> };
  };
  const api = target.PluginApi ?? {};
  api.libraries = { ...(api.libraries ?? {}), Mousetrap: mousetrap };
  target.PluginApi = api;
}

export function clearMousetrap(): void {
  keys.clear();
}

/** How many handlers one key currently holds. */
export function boundCount(key: string): number {
  return keys.get(key)?.size ?? 0;
}

/** Run every handler bound to a key, as the host would on a keypress. */
export function pressKey(
  key: string,
  overrides?: Partial<KeyboardEvent>
): void {
  const set = keys.get(key);
  if (!set) return;
  const event = {
    preventDefault: () => undefined,
    ...overrides,
  } as KeyboardEvent;
  for (const handler of set) handler(event);
}
