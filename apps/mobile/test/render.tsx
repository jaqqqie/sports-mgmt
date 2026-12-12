/**
 * `renderApp(element, options)` (contract in `_helpers.d.ts`): wraps the element in the providers the real
 * root layout has (theme, query client, session) over fakes for everything native, installs the fake API
 * as `fetch`, renders, and settles. See `fake-api/setup.ts` for the module mocks it drives.
 */
import { jest } from "@jest/globals";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";
import { AccessibilityInfo, AppState, Dimensions, PixelRatio, Share } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { setFocusObserver } from "@/a11y/focus";
import { createQueryClient, wireFocusManager } from "@/api/query-client";
import { SessionProvider } from "@/auth/session";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { resetInviteDrafts } from "@/features/staff/inviteDraft";
import { ThemeProvider } from "@/ui";
import type {
  FakeDevice,
  FocusSpy,
  NavSim,
  RenderApp,
  RenderedApp,
  RouterSpy,
  Variant,
} from "./_helpers";
import { createFakeApi, type FakeApiImpl } from "./fake-api";
import { onCleanup } from "./fake-api/cleanup";
import { asImpl, createFakeDevice } from "./fake-api/device";
import { harness, normaliseHref } from "./fake-api/harness";

export { createFakeDevice };

export const VARIANTS: readonly Variant[] = (["light", "dark"] as const).flatMap((scheme) =>
  (["phone", "ipad"] as const).map((viewport) => ({
    scheme,
    viewport,
    label: `${scheme}/${viewport}`,
  })),
);

const WIDTH = { phone: 390, ipad: 820 } as const;
const HEIGHT = { phone: 844, ipad: 1180 } as const;

function makeRouterSpy(): RouterSpy {
  const calls = harness.router.calls;
  const navigations = () =>
    calls.filter(
      (c) =>
        c.method === "push" ||
        c.method === "replace" ||
        c.method === "navigate" ||
        c.method === "dismissTo",
    );
  return {
    get calls() {
      return calls;
    },
    lastHref: () => navigations().at(-1)?.href ?? null,
    hrefs: () => navigations().flatMap((c) => (c.href === null ? [] : [c.href])),
    wentBack: () =>
      calls.some((c) => c.method === "back" || c.method === "dismiss" || c.method === "dismissAll"),
  };
}

function makeNavSim(): NavSim {
  return {
    async requestBack(actionType = "GO_BACK") {
      const entry = harness.prevent[0];
      await act(async () => {
        if (entry?.prevent && entry.callback) {
          entry.callback({
            data: { action: { type: actionType } },
            repeat: () => {
              harness.nav.left = true;
            },
          });
        } else {
          harness.nav.left = true;
        }
      });
    },
    get left() {
      return harness.nav.left;
    },
    async refocus() {
      await act(async () => {
        for (const listener of harness.refocusListeners) listener();
      });
    },
  };
}

function installDeviceSpies(
  device: FakeDevice,
  announcements: string[],
  fontScale: number,
  viewport: "phone" | "ipad",
) {
  const impl = asImpl(device);

  const addListener = jest.spyOn(AppState, "addEventListener").mockImplementation(((
    event: string,
    listener: (s: "active" | "inactive" | "background") => void,
  ) => {
    if (event === "change") impl.appStateListeners.add(listener);
    return { remove: () => impl.appStateListeners.delete(listener) };
  }) as never);
  onCleanup(() => addListener.mockRestore());

  const original = Object.getOwnPropertyDescriptor(AppState, "currentState");
  Object.defineProperty(AppState, "currentState", {
    configurable: true,
    get: () => device.appState.current,
  });
  onCleanup(() => {
    if (original) Object.defineProperty(AppState, "currentState", original);
    else delete (AppState as unknown as Record<string, unknown>).currentState;
  });

  const announce = jest
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockImplementation((message: string) => {
      announcements.push(message);
    });
  const focus = jest.spyOn(AccessibilityInfo, "setAccessibilityFocus").mockImplementation(() => {});
  const reader = jest.spyOn(AccessibilityInfo, "isScreenReaderEnabled").mockResolvedValue(false);
  onCleanup(() => {
    announce.mockRestore();
    focus.mockRestore();
    reader.mockRestore();
  });

  const share = jest.spyOn(Share, "share").mockImplementation((async (content: {
    message?: string;
  }) => {
    impl.recordShare(content.message ?? "");
    return { action: Share.sharedAction };
  }) as never);
  onCleanup(() => share.mockRestore());

  const realNow = Date.now.bind(Date);
  const base = realNow();
  const now = jest.spyOn(Date, "now").mockImplementation(() => base + impl.clockOffset);
  onCleanup(() => now.mockRestore());

  const font = jest.spyOn(PixelRatio, "getFontScale").mockReturnValue(fontScale);
  onCleanup(() => font.mockRestore());

  const metrics = {
    width: WIDTH[viewport],
    height: HEIGHT[viewport],
    scale: 3,
    fontScale,
  };
  const before = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
  Dimensions.set({ window: metrics, screen: metrics });
  onCleanup(() => Dimensions.set(before));
}

function TestProviders({
  scheme,
  queryClient,
  frame,
  children,
}: {
  scheme: "light" | "dark";
  queryClient: QueryClient;
  frame: { x: number; y: number; width: number; height: number };
  children: ReactNode;
}) {
  return (
    <SafeAreaProvider initialMetrics={{ frame, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider scheme={scheme}>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>{children}</SessionProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

export const renderApp: RenderApp = async (element: ReactElement, options = {}) => {
  const { scheme = "light", viewport = "phone", params = {}, fontScale = 1 } = options;
  const api = (options.api ?? createFakeApi()) as FakeApiImpl;
  const device = options.device ?? createFakeDevice();
  const announcements: string[] = [];

  harness.device = device;
  harness.auth = api.auth;
  harness.params = params;
  // A new array per render: an earlier render's `router.calls` keeps what it recorded (the stack tests read several screens' calls at the end).
  harness.router.calls = [];
  harness.prevent.length = 0;
  harness.nav.left = false;
  harness.stackRoutes = 2;
  harness.focused = true;
  harness.dispatched.length = 0;
  harness.title = null;
  harness.setParams = [];
  harness.tabRepress.clear();
  harness.scrollRefs.clear();
  installDeviceSpies(device, announcements, fontScale, viewport);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: unknown) =>
    api.handle(input, init as never)) as unknown as typeof fetch;
  onCleanup(() => {
    globalThis.fetch = originalFetch;
  });

  const history: Array<{ testID: string | null; keyboard: boolean }> = [];
  setFocusObserver((node, { keyboard }) => {
    const target = node as { props?: { testID?: string }; focus?: unknown };
    history.push({
      testID: target.props?.testID ?? null,
      keyboard: keyboard && typeof target.focus === "function",
    });
  });
  onCleanup(() => setFocusObserver(null));
  const focus: FocusSpy = {
    testID: () => history.at(-1)?.testID ?? null,
    keyboardRaised: () => history.at(-1)?.keyboard ?? false,
    history: () => history.flatMap((h) => (h.testID === null ? [] : [h.testID])),
  };

  const queryClient = createQueryClient({ queryRetryDelay: 0 });
  const unwire = wireFocusManager();
  onCleanup(() => {
    unwire();
    queryClient.clear();
    setGoneNotice(null);
    resetInviteDrafts();
  });

  const frame = { x: 0, y: 0, width: WIDTH[viewport], height: HEIGHT[viewport] };
  const view = await render(
    <TestProviders scheme={scheme} queryClient={queryClient} frame={frame}>
      {element}
    </TestProviders>,
  );

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 50; i++) {
      await act(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });
      if (api.inFlight === 0 && queryClient.isFetching() === 0 && queryClient.isMutating() === 0) {
        // one more turn so effects that react to the last response run
        await act(async () => {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        });
        if (api.inFlight === 0 && queryClient.isFetching() === 0 && queryClient.isMutating() === 0)
          return;
      }
    }
  };

  const rendered: RenderedApp = {
    view,
    api,
    auth: api.auth,
    device,
    router: makeRouterSpy(),
    nav: makeNavSim(),
    focus,
    announcements,
    queryClient,
    byTestId: (id) => view.getByTestId(id),
    queryByTestId: (id) => view.queryByTestId(id),
    settle,
  };
  await settle();
  return rendered;
};

/** Simulates another screen being pushed over (false) or popped off (true) the rendered one. */
export async function setScreenFocused(focused: boolean): Promise<void> {
  harness.focused = focused;
  await act(async () => {
    for (const l of harness.focusListeners) l(focused);
  });
}

export { normaliseHref };
