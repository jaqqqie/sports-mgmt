/** 048: fixtures and set-up for the emergency tests. Nothing here imports the feature, so it compiles before it exists. */
import { beforeEach } from "@jest/globals";
import { AUTH_STORAGE_KEY, resetFreshInstallCheck } from "@/auth/secure-storage";
import { createFakeApi, type FakeApiImpl } from "../fake-api";
import { onCleanup } from "../fake-api/cleanup";
import { asImpl, createFakeDevice, type FakeDeviceImpl } from "../fake-api/device";
import type { EmergencyPlayer, EmergencyTeam } from "../fake-api/emergency";
import { harness } from "../fake-api/harness";

export const ADULT = "00000000-0000-4000-8000-0000000000a1";
export const OTHER_ADULT = "00000000-0000-4000-8000-0000000000b2";
export const id = (n: number) => `0f000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const TEAM_A = id(901);
export const TEAM_B = id(902);
export const DAY = 24 * 60 * 60 * 1000;
export const MINUTE = 60 * 1000;

/** Words that only the children's details hold: none may be readable in anything the phone stores. */
export const SECRETS = [
  "Qznote",
  "Qzfirst",
  "Qzlast",
  "Qzaunt",
  "Qzguardian",
  "5125550177",
  "5125550188",
];

/** The phone's own date, `days` from `now`, as YYYY-MM-DD. */
export function localDay(days: number, now: number = Date.now()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function player(n: number, over: Partial<EmergencyPlayer> = {}): EmergencyPlayer {
  return {
    registrationId: id(n),
    firstName: `Qzfirst${n}`,
    lastName: "Qzlast",
    grade: "3",
    age: 8,
    shared: true,
    health: { nothing: false, note: "Qznote peanut allergy" },
    contacts: [{ name: "Qzaunt Lee", relationship: "Aunt", phone: "+15125550177" }],
    guardians: [{ name: "Qzguardian Ray", phone: "+15125550188" }],
    ...over,
  };
}

export function team(
  teamId: string,
  players: EmergencyPlayer[],
  over: Partial<EmergencyTeam> = {},
): EmergencyTeam {
  return {
    teamId,
    teamName: "3rd–4th Navy",
    orgName: "Chargers",
    lastDay: localDay(60),
    players,
    ...over,
  };
}

export const TEAMS = (): EmergencyTeam[] => [
  team(TEAM_A, [player(1), player(2)]),
  team(TEAM_B, [player(3)], { teamName: "5th Gold" }),
];

/** What supabase-js keeps under `AUTH_STORAGE_KEY`; the access token is long expired. */
export function storeSignIn(device: FakeDeviceImpl, adultId: string = ADULT): void {
  device.secureStore.set(
    AUTH_STORAGE_KEY,
    JSON.stringify({
      access_token: "expired-access-token",
      refresh_token: "fake-refresh-token",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) - 7200,
      token_type: "bearer",
      user: { id: adultId, email: "alice.rivera@example.test" },
    }),
  );
}

export interface Phone {
  api: FakeApiImpl;
  device: FakeDeviceImpl;
}

/** A signed-in phone with the fake API as `fetch`, without rendering anything. */
export function newPhone(teams: EmergencyTeam[] = TEAMS()): Phone {
  resetFreshInstallCheck();
  const api = createFakeApi();
  api.seed({ emergency: { teams } });
  const device = asImpl(createFakeDevice());
  harness.device = device;
  harness.auth = api.auth;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: unknown) =>
    api.handle(input, init as never)) as unknown as typeof fetch;
  onCleanup(() => {
    globalThis.fetch = originalFetch;
  });
  return { api, device };
}

/** A fresh phone for every test in the file. */
export function freshPhone(): Phone {
  const phone = {} as Phone;
  beforeEach(() => {
    Object.assign(phone, newPhone());
  });
  return phone;
}

/** Holds the next request to `path` until `release()`; the rest pass. */
export function hold(path: string): { release(): void; reached: Promise<void> } {
  const through = globalThis.fetch;
  let release!: () => void;
  let arrived!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  let held = false;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const answer = await through(input as never, init as never);
    if (!held && String(input).includes(path)) {
      held = true;
      arrived();
      await gate;
    }
    return answer;
  }) as typeof fetch;
  return { release, reached };
}

/** Everything the phone holds, as the text a reader could get out of it: keychain and files, plain and base64-decoded. */
export function everythingStored(device: FakeDeviceImpl): string {
  const out: string[] = [];
  const add = (b: Buffer) => {
    const text = b.toString("latin1");
    out.push(text, b.toString("utf16le"), Buffer.from(text, "base64").toString("latin1"));
    out.push(Buffer.from(text, "hex").toString("latin1"));
  };
  for (const name of device.disk.names()) add(Buffer.from(device.disk.read(name) as Uint8Array));
  for (const key of device.secureStore.keys())
    add(Buffer.from(device.secureStore.get(key) as string));
  return out.join("\n");
}
