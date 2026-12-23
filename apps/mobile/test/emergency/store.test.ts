/**
 * 048 A2, A6: the saved copy. Encrypted, keyed in the keychain, never kept without a screen lock, cleared when the table says so.
 */
import { describe, expect, it } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { ensureFreshInstall, resetFreshInstallCheck, SECURE_KEYS } from "@/auth/secure-storage";
import { enforceInactivityLimit, sessionExpired, signOut, touchLastActive } from "@/auth/session";
import {
  clearEmergency,
  EMERGENCY_FILE,
  EMERGENCY_MAX_AGE_MS,
  readEmergency,
  saveEmergency,
} from "@/emergency/store";
import {
  ADULT,
  DAY,
  everythingStored,
  freshPhone,
  localDay,
  OTHER_ADULT,
  player,
  SECRETS,
  TEAM_A,
  TEAM_B,
  TEAMS,
  team,
} from "./_support";

const phone = freshPhone();
const NOW = new Date(2027, 8, 1, 12).getTime();
const teams = () => [
  team(TEAM_A, [player(1), player(2)], { lastDay: localDay(60, NOW) }),
  team(TEAM_B, [player(3)], { lastDay: localDay(60, NOW) }),
];
const save = (now = NOW, list = teams()) => saveEmergency(ADULT, list, now);
const status = async (now = NOW, adult = ADULT) => (await readEmergency(adult, now)).status;
const file = () => phone.device.disk.read(EMERGENCY_FILE);
const key = () => phone.device.secureStore.get(SECURE_KEYS.emergencyKey);
const nothingKept = () => {
  expect(file()).toBeNull();
  expect(key()).toBeNull();
};

describe("saving and reading", () => {
  it("reads back what was saved, with when", async () => {
    expect(await save()).toBe("saved");
    expect(await readEmergency(ADULT, NOW + 1000)).toEqual({
      status: "ready",
      savedAt: NOW,
      teams: teams(),
    });
  });

  it("has nothing before anything was saved", async () => {
    expect(await readEmergency(ADULT, NOW)).toEqual({ status: "none" });
  });

  it("stores nothing readable: the file and the keychain never hold the text", async () => {
    await save();
    expect(EMERGENCY_FILE).toBe("emergency.bin");
    expect(file()).not.toBeNull();
    const stored = everythingStored(phone.device);
    for (const word of SECRETS) expect(stored).not.toContain(word);
  });

  it("keeps the key only while unlocked, on this phone", async () => {
    await save();
    expect(SECURE_KEYS.emergencyKey).toBeDefined();
    expect(key()).not.toBeNull();
    expect(phone.device.secureAccess.get(SECURE_KEYS.emergencyKey)).toBe(
      SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    );
    // a 256-bit key
    expect(Buffer.from(key() as string, "base64").length >= 32).toBe(true);
  });

  it("a later save replaces the whole copy", async () => {
    await save();
    await save(NOW + 1000, [team(TEAM_A, [player(2)], { lastDay: localDay(60, NOW) })]);
    const read = await readEmergency(ADULT, NOW + 2000);
    expect(read.status === "ready" && read.teams.flatMap((t) => t.players)).toEqual([player(2)]);
  });
});

describe("no screen lock", () => {
  it("keeps nothing", async () => {
    phone.device.screenLock = false;
    expect(await save()).toBe("no_screen_lock");
    nothingKept();
  });

  it("clears a copy when the lock is turned off", async () => {
    await save();
    phone.device.screenLock = false;
    expect(await status()).toBe("none");
    nothingKept();
  });

  it("a passcode without biometrics is a screen lock", async () => {
    phone.device.biometrics.enrolled = false;
    expect(await save()).toBe("saved");
    expect(await status()).toBe("ready");
  });
});

describe("a crash, a damaged file, a missing key", () => {
  const stillTheFirst = async () => {
    const read = await readEmergency(ADULT, NOW + 2000);
    expect(read.status === "ready" && read.savedAt).toBe(NOW);
  };
  const second = () =>
    save(NOW + 1000, [team(TEAM_A, [player(9)], { lastDay: localDay(60, NOW) })]).catch(() => {});

  it("dying between writing and swapping keeps the last good copy", async () => {
    await save();
    phone.device.disk.faults.move = /emergency/;
    await second();
    await stillTheFirst();
  });

  it("dying while writing keeps the last good copy", async () => {
    await save();
    phone.device.disk.faults.tornWrite = /emergency/;
    await second();
    await stillTheFirst();
  });

  it.each([
    [
      "a changed byte",
      (data: Uint8Array) => {
        data[data.length - 20] = (data[data.length - 20] as number) ^ 1;
        return data;
      },
    ],
    ["a cut-off file", (data: Uint8Array) => data.slice(0, 10)],
    ["an empty file", () => new Uint8Array(0)],
  ])("%s reads as nothing and is cleared", async (_what, damage) => {
    await save();
    phone.device.disk.put(EMERGENCY_FILE, damage(file() as Uint8Array));
    expect(await status()).toBe("none");
    nothingKept();
  });

  it("a missing key reads as nothing and the file is removed", async () => {
    await save();
    await SecureStore.deleteItemAsync(SECURE_KEYS.emergencyKey);
    expect(await status()).toBe("none");
    expect(file()).toBeNull();
  });
});

describe("time", () => {
  it("lasts 7 days without an update", async () => {
    expect(EMERGENCY_MAX_AGE_MS).toBe(7 * DAY);
    await save();
    expect(await status(NOW + 7 * DAY - 1000)).toBe("ready");
    expect(await status(NOW + 7 * DAY + 1000)).toBe("expired");
    nothingKept();
  });

  it("a clock moved back more than a day expires it; a little does not", async () => {
    await save();
    expect(await status(NOW - 60 * 60 * 1000)).toBe("ready");
    expect(await status(NOW - DAY - 1000)).toBe("expired");
    nothingKept();
  });

  it("keeps a team through the season's last day and drops it after", async () => {
    await save(NOW, [
      team(TEAM_A, [player(1)], { lastDay: localDay(1, NOW) }),
      team(TEAM_B, [player(3)], { lastDay: localDay(3, NOW) }),
    ]);
    const on = async (days: number) => {
      const read = await readEmergency(ADULT, NOW + days * DAY);
      return read.status === "ready" ? read.teams.map((t) => t.teamId) : read.status;
    };
    expect(await on(1)).toEqual([TEAM_A, TEAM_B]);
    expect(await on(2)).toEqual([TEAM_B]);
    expect(await on(4)).not.toBe("ready");
    expect(Array.isArray(await on(4))).toBe(false);
    expect(file()).toBeNull();
  });
});

describe("whose it is, and clearing", () => {
  it("another adult gets nothing, and the copy goes", async () => {
    await save();
    expect(await status(NOW, OTHER_ADULT)).toBe("none");
    nothingKept();
    expect(await status(NOW, ADULT)).toBe("none");
  });

  it("clearEmergency removes the file and the key", async () => {
    await save();
    await clearEmergency();
    nothingKept();
    expect(await status()).toBe("none");
  });

  it("clearing deletes the key first: a file that cannot be deleted is still unreadable", async () => {
    await save();
    phone.device.disk.faults.remove = /emergency/;
    await clearEmergency().catch(() => {});
    expect(key()).toBeNull();
    expect(
      await readEmergency(ADULT, NOW).then(
        (r) => r.status,
        () => "failed",
      ),
    ).not.toBe("ready");
  });

  it.each(["local", "global"] as const)("sign-out (%s) clears it", async (scope) => {
    await save();
    await signOut(scope);
    nothingKept();
  });

  it("an ended session clears it", async () => {
    await save();
    await sessionExpired();
    nothingKept();
  });

  it("30 days unused clears it", async () => {
    await save();
    await touchLastActive(NOW - 31 * DAY);
    expect(await enforceInactivityLimit(NOW)).toBe(true);
    nothingKept();
  });

  it("a fresh install clears it", async () => {
    await save();
    phone.device.installMarker.present = false;
    resetFreshInstallCheck();
    await ensureFreshInstall();
    expect(key()).toBeNull();
    expect(await status()).toBe("none");
    expect(file()).toBeNull();
  });

  it("the default time is the phone's clock", async () => {
    await saveEmergency(ADULT, TEAMS());
    expect((await readEmergency(ADULT)).status).toBe("ready");
  });
});
