/** 028 A2/A4: a phone setting known before a component mounts is what its first render sees (no flash of blur or slide). */
import { describe, expect, it } from "@jest/globals";
import { act, render } from "@testing-library/react-native";
import { createSettingStore, type SettingStore, useSetting } from "@/ui/accessibilitySettings";

function Probe({ store, seen }: { store: SettingStore; seen: boolean[] }) {
  seen.push(useSetting(store));
  return null;
}

function setup(read: () => Promise<boolean>) {
  let push: (v: boolean) => void = () => {};
  const store = createSettingStore(read, (onChange) => {
    push = onChange;
    return () => {};
  });
  const seen: boolean[] = [];
  return { store, seen, push: (v: boolean) => push(v) };
}

describe("[028] setting store", () => {
  it("a value read before mount is used on the first render", async () => {
    const s = setup(() => Promise.resolve(true));
    await act(async () => {});
    await render(<Probe store={s.store} seen={s.seen} />);
    expect(s.seen[0]).toBe(true);
  });

  it("a change after mount reaches the component", async () => {
    const s = setup(() => Promise.resolve(false));
    await render(<Probe store={s.store} seen={s.seen} />);
    await act(async () => s.push(true));
    expect(s.seen.at(-1)).toBe(true);
  });

  it("a failed read leaves the setting off", async () => {
    const s = setup(() => Promise.reject(new Error("no")));
    await act(async () => {});
    expect(s.store.get()).toBe(false);
  });
});
