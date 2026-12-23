/**
 * 048 A2, A5, A6: fetching the copy, and the openings saved on the phone until the server has them.
 */
import { describe, expect, it } from "@jest/globals";
import { signOut } from "@/auth/session";
import { flushOpenings, recordOpening } from "@/emergency/openings";
import { refreshEmergency } from "@/emergency/refresh";
import { clearEmergency, EMERGENCY_FILE, readEmergency } from "@/emergency/store";
import { ADULT, freshPhone, hold, id, MINUTE, OTHER_ADULT, player, TEAM_A, team } from "./_support";

const phone = freshPhone();
const DETAILS = "/v1/emergency/details";
const OPENINGS = "/v1/emergency/openings";
const fetched = () => phone.api.callsTo("POST", DETAILS).length;
const names = async () => {
  const read = await readEmergency(ADULT);
  return read.status === "ready"
    ? read.teams.flatMap((t) => t.players.map((p) => p.firstName))
    : read.status;
};
const openingsFile = (adult = ADULT) => `openings-${adult}.json`;
interface Saved {
  id: string;
  registrationId: string;
  openedAt: string;
}
const pending = (adult = ADULT): Saved[] => {
  const data = phone.device.disk.read(openingsFile(adult));
  return data ? (JSON.parse(Buffer.from(data).toString("utf8")) as Saved[]) : [];
};
const sent = () =>
  phone.api.callsTo("POST", OPENINGS).map((c) => (c.body as { openings: Saved[] }).openings);
const NOW = Date.UTC(2027, 8, 1, 17);

describe("refreshEmergency", () => {
  it("saves what the server answers", async () => {
    const result = await refreshEmergency(ADULT);
    expect(result?.kept).toBe(true);
    expect(result?.teams.length).toBeGreaterThan(0);
    expect(await names()).toEqual(["Qzfirst1", "Qzfirst2", "Qzfirst3"]);
  });

  it("skips a copy just saved unless forced", async () => {
    await refreshEmergency(ADULT);
    expect(await refreshEmergency(ADULT)).toBeNull();
    expect(fetched()).toBe(1);
    expect(await refreshEmergency(ADULT, { force: true })).not.toBeNull();
    expect(fetched()).toBe(2);
  });

  it("asks again later", async () => {
    const real = Date.now;
    let offset = 0;
    Date.now = () => real.call(Date) + offset;
    try {
      await refreshEmergency(ADULT);
      offset = 16 * MINUTE;
      expect(await refreshEmergency(ADULT)).not.toBeNull();
      expect(fetched()).toBe(2);
    } finally {
      Date.now = real;
    }
  });

  it("each answer replaces the whole copy", async () => {
    await refreshEmergency(ADULT);
    phone.api.seed({ emergency: { teams: [team(TEAM_A, [player(2)])] } });
    await refreshEmergency(ADULT, { force: true });
    expect(await names()).toEqual(["Qzfirst2"]);
  });

  it("an empty answer clears the copy", async () => {
    await refreshEmergency(ADULT);
    phone.api.seed({ emergency: { teams: [] } });
    await refreshEmergency(ADULT, { force: true });
    expect(await names()).toBe("none");
    expect(phone.device.disk.read(EMERGENCY_FILE)).toBeNull();
  });

  it.each([
    ["no network", "network" as const],
    ["a 500", { status: 500, code: "internal" as const }],
    ["a 429", { status: 429, code: "rate_limited" as const }],
  ])("%s rejects and changes nothing", async (_what, failure) => {
    await refreshEmergency(ADULT);
    const before = phone.device.disk.read(EMERGENCY_FILE);
    phone.api.fail("POST", DETAILS, failure);
    await expect(refreshEmergency(ADULT, { force: true })).rejects.toThrow();
    expect(phone.device.disk.read(EMERGENCY_FILE)).toEqual(before);
    expect(await names()).toEqual(["Qzfirst1", "Qzfirst2", "Qzfirst3"]);
  });

  it.each([
    ["clearing", () => clearEmergency()],
    ["sign-out", () => signOut("local")],
  ])("an answer that arrives after %s is not saved", async (_what, clear) => {
    const held = hold(DETAILS);
    const running = refreshEmergency(ADULT).catch(() => null);
    await held.reached;
    await clear();
    held.release();
    await running;
    expect(phone.device.disk.read(EMERGENCY_FILE)).toBeNull();
    expect(await names()).toBe("none");
  });

  it("on a phone with no screen lock gives the teams and keeps nothing", async () => {
    phone.device.screenLock = false;
    const result = await refreshEmergency(ADULT);
    expect(result?.kept).toBe(false);
    expect(result?.teams.length).toBeGreaterThan(0);
    expect(phone.device.disk.read(EMERGENCY_FILE)).toBeNull();
  });
});

describe("openings", () => {
  it("saves the opening as ids and a time, and nothing else", async () => {
    await refreshEmergency(ADULT);
    await recordOpening(ADULT, id(1), NOW);
    const [one, ...rest] = pending();
    expect(rest).toEqual([]);
    expect(Object.keys(one as Saved).sort()).toEqual(["id", "openedAt", "registrationId"]);
    expect(one).toMatchObject({ registrationId: id(1), openedAt: new Date(NOW).toISOString() });
    expect(one?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps openings saved at the same moment", async () => {
    await Promise.all([recordOpening(ADULT, id(1)), recordOpening(ADULT, id(2))]);
    expect(
      pending()
        .map((o) => o.registrationId)
        .sort(),
    ).toEqual([id(1), id(2)]);
  });

  it("never rejects, even when the phone cannot save", async () => {
    phone.device.disk.faults.write = /openings/;
    await expect(recordOpening(ADULT, id(1))).resolves.toBeUndefined();
    await flushOpenings(ADULT); // it waits in memory: not for the next test
  });

  it("sends them and forgets the ones the server dealt with", async () => {
    await recordOpening(ADULT, id(1));
    await flushOpenings(ADULT);
    expect(sent()[0]?.map((o) => o.registrationId)).toEqual([id(1)]);
    expect(pending()).toEqual([]);
    await flushOpenings(ADULT);
    expect(sent().flat()).toHaveLength(1);
  });

  it("keeps what was not dealt with", async () => {
    await recordOpening(ADULT, id(1));
    await recordOpening(ADULT, id(2));
    const kept = pending().find((o) => o.registrationId === id(2)) as Saved;
    phone.api.seed({ emergency: { teams: [], notDone: [kept.id] } });
    await flushOpenings(ADULT);
    expect(pending()).toEqual([kept]);
  });

  it.each([
    ["no network", "network" as const],
    ["a 500", { status: 500, code: "internal" as const }],
  ])("keeps everything through %s, and sends the same ids again", async (_what, failure) => {
    await recordOpening(ADULT, id(1));
    const before = pending();
    phone.api.fail("POST", OPENINGS, failure, 2);
    await flushOpenings(ADULT).catch(() => {});
    await flushOpenings(ADULT).catch(() => {});
    expect(pending()).toEqual(before);
    await flushOpenings(ADULT);
    expect(sent().at(-1)).toEqual(before);
    expect(pending()).toEqual([]);
  });

  it("an opening saved while others are being sent is not lost", async () => {
    await recordOpening(ADULT, id(1));
    const held = hold(OPENINGS);
    const flushing = flushOpenings(ADULT);
    await held.reached;
    const recording = recordOpening(ADULT, id(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    held.release();
    await Promise.all([flushing, recording]);
    const delivered = [...sent().flat(), ...pending()].map((o) => o.registrationId);
    expect(delivered).toContain(id(2));
  });

  it("never sends more than 200 at once, and loses none", async () => {
    const many: Saved[] = Array.from({ length: 250 }, (_, i) => ({
      id: id(1000 + i),
      registrationId: id(1),
      openedAt: new Date(NOW).toISOString(),
    }));
    phone.device.disk.put(openingsFile(), new Uint8Array(Buffer.from(JSON.stringify(many))));
    await flushOpenings(ADULT);
    await flushOpenings(ADULT);
    for (const batch of sent()) expect(batch.length).toBeLessThanOrEqual(200);
    expect(
      new Set(
        sent()
          .flat()
          .map((o) => o.id),
      ).size,
    ).toBe(250);
    expect(pending()).toEqual([]);
  });

  it("survive sign-out and clearing, and are sent only for the adult who opened", async () => {
    await recordOpening(ADULT, id(1));
    await signOut("local");
    await clearEmergency();
    expect(pending()).toHaveLength(1);
    phone.api.auth.signedIn = true;
    phone.api.auth.adultId = OTHER_ADULT;
    await flushOpenings(OTHER_ADULT);
    expect(sent()).toEqual([]);
    expect(pending()).toHaveLength(1);
    phone.api.auth.adultId = ADULT;
    await flushOpenings(ADULT);
    expect(
      sent()
        .flat()
        .map((o) => o.registrationId),
    ).toEqual([id(1)]);
  });
});
