/** T034: the Supabase client is auth-only, uses the SecureStore adapter and only public config. */
import { describe, expect, it, jest } from "@jest/globals";

describe("[FR-005] supabase client", () => {
  it("is created with the publishable key, the secure storage adapter and mobile-safe auth options", () => {
    const auth = { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() };
    const createClient = jest.fn((..._args: unknown[]) => ({ auth, from: jest.fn() }));
    jest.doMock("@supabase/supabase-js", () => ({ createClient }));
    jest.doMock("react-native-url-polyfill/auto", () => ({}));
    let mod: typeof import("@/auth/supabase") | undefined;
    jest.isolateModules(() => {
      mod = jest.requireActual("@/auth/supabase");
    });
    const exported = mod as typeof import("@/auth/supabase");

    expect(exported.getAuth()).toBe(auth);
    expect(exported.getAuth()).toBe(auth); // one client
    expect(createClient).toHaveBeenCalledTimes(1);
    const [url, key, options] = createClient.mock.calls[0] as [
      string,
      string,
      { auth: Record<string, unknown> },
    ];
    expect(url).toBe(process.env.EXPO_PUBLIC_SUPABASE_URL);
    expect(key).toBe(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    expect(options.auth).toMatchObject({
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    });
    expect(typeof (options.auth.storage as { getItem: unknown }).getItem).toBe("function");
    // Auth only: nothing else of the client (no `from`, no `rpc`) is exported.
    expect(Object.keys(exported).sort()).toEqual(["getAuth", "wireAuthRefresh"]);
    jest.dontMock("@supabase/supabase-js");
    jest.dontMock("react-native-url-polyfill/auto");
  });
});
