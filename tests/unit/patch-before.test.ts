/**
 * `patch.before` must return the whole argument list.
 *
 * React calls a function component with `(props, legacyContext)`, and Stash's
 * patched component threads that list through every hook:
 *
 *     args = beforeHook(...args);
 *     result = component(...args);
 *     result = afterHook(...args, result);
 *
 * A before-hook that returns only `[props]` makes every later after-hook read
 * the render as its `context` and `undefined` as its `original`; returning
 * that `original` blanks the component. It happened in the wild: the user's
 * external-player-launcher patches `SettingGroup` that way, and the About
 * page's version block and the plugin cards went empty.
 */
import { describe, expect, it } from "vitest";
import { beforeProps } from "@/native/plugin-api";

describe("beforeProps", () => {
  it("rewrites the props and keeps React's legacy context argument", () => {
    const context = { legacy: true };
    const hook = beforeProps((props) => ({ ...props, added: true }));
    const args = hook({ a: 1 }, context);
    expect(args).toHaveLength(2);
    expect(args[0]).toEqual({ a: 1, added: true });
    expect(args[1]).toBe(context);
  });

  it("leaves the arguments untouched when the rewrite declines", () => {
    const hook = beforeProps(() => undefined);
    const original = [{ a: 1 }, { legacy: true }];
    expect(hook(...original)).toEqual(original);
  });

  it("keeps an after-hook's `original` where Stash puts it", () => {
    const context = { legacy: true };
    const component = (props: { value?: string }) => ({
      rendered: props?.value,
    });
    const before = beforeProps((props) => ({ ...props, value: "new" }));
    const seen: unknown[] = [];
    const after = (...args: unknown[]) => {
      seen.push(...args);
      return args[args.length - 1];
    };

    // Stash's own apply: before -> component -> after.
    let args: unknown[] = [{ value: "old" }, context];
    args = before(...args);
    let result: unknown = (component as (...a: unknown[]) => unknown)(...args);
    result = after(...args, result);

    expect(result).toEqual({ rendered: "new" });
    expect(seen[0]).toEqual({ value: "new" });
    expect(seen[1]).toBe(context);
    expect(seen[2]).toEqual({ rendered: "new" });
  });
});
