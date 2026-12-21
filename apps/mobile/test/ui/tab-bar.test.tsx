/** 028 [A1] The floating bar's behaviour: which tabs it draws, how a press reaches the navigator, what it says to a screen reader. */
import { describe, expect, it, jest } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import { TabBar } from "@/ui";
import { renderApp } from "../render";

type Props = Parameters<typeof TabBar>[0];

const ROUTES = [
  { key: "home-1", name: "home" },
  { key: "chat-1", name: "chat" },
  { key: "admin-1", name: "admin" },
];

function setup(opts: { index?: number; prevent?: boolean; hideAdmin?: boolean } = {}) {
  const emit = jest.fn((_event: unknown) => ({ defaultPrevented: opts.prevent === true }));
  const navigateToTab = jest.fn();
  const descriptors = Object.fromEntries(
    ROUTES.map((r) => [
      r.key,
      {
        options: {
          title: r.name,
          tabBarAccessibilityLabel: r.name === "chat" ? "Chat, 3 unread" : r.name,
          tabBarButtonTestID: `tab-${r.name}`,
          tabBarLabel: () => <Text>{r.name}</Text>,
          ...(r.name === "admin" && opts.hideAdmin ? { href: null } : null),
        },
      },
    ]),
  );
  const props = {
    state: { index: opts.index ?? 0, routes: ROUTES },
    descriptors,
    emitter: { emit },
    navigateToTab,
    insets: { top: 0, right: 0, bottom: 34, left: 0 },
  } as unknown as Props;
  return { props, emit, navigateToTab };
}

describe("[028 A1] TabBar", () => {
  it("draws a tab per visible route, and none for a hidden one", async () => {
    const r = await renderApp(<TabBar {...setup({ hideAdmin: true }).props} />);
    expect(r.view.queryByTestId("tab-home")).toBeTruthy();
    expect(r.view.queryByTestId("tab-chat")).toBeTruthy();
    expect(r.view.queryByTestId("tab-admin")).toBeNull();
  });

  it("marks the current tab selected, and speaks the tab's own label", async () => {
    const r = await renderApp(<TabBar {...setup({ index: 1 }).props} />);
    expect(r.byTestId("tab-chat").props.accessibilityState).toMatchObject({ selected: true });
    expect(r.byTestId("tab-home").props.accessibilityState).toMatchObject({ selected: false });
    expect(r.byTestId("tab-chat").props.accessibilityLabel).toBe("Chat, 3 unread");
    expect(r.byTestId("tab-chat").props.accessibilityRole).toBe("tab");
  });

  it("a press emits tabPress, then goes to the tab", async () => {
    const s = setup();
    const r = await renderApp(<TabBar {...s.props} />);
    await userEvent.press(r.byTestId("tab-chat"));
    expect(s.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "tabPress", target: "chat-1" }),
    );
    expect(s.navigateToTab).toHaveBeenCalledWith("chat-1");
  });

  it("a listener that prevents the default stops the move", async () => {
    const s = setup({ prevent: true });
    const r = await renderApp(<TabBar {...s.props} />);
    await userEvent.press(r.byTestId("tab-chat"));
    expect(s.navigateToTab).not.toHaveBeenCalled();
  });

  it("re-pressing the current tab emits tabPress (pop to root, scroll to top) and does not navigate", async () => {
    const s = setup();
    const r = await renderApp(<TabBar {...s.props} />);
    await userEvent.press(r.byTestId("tab-home"));
    expect(s.emit).toHaveBeenCalled();
    expect(s.navigateToTab).not.toHaveBeenCalled();
  });
});
