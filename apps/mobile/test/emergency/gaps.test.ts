/** 048: ways the notes or an opening could be lost, or a player who left could come back, found when the build was read. */
import { describe, expect, it, jest } from "@jest/globals";
import * as LocalAuthentication from "expo-local-authentication";
import { signOut } from "@/auth/session";
import { getAuth } from "@/auth/supabase";
import { flushOpenings, recordOpening } from "@/emergency/openings";
import { refreshEmergency } from "@/emergency/refresh";
import { readEmergency, saveEmergency } from "@/emergency/store";
import { ADULT, freshPhone, hold, id, player, TEAM_A, TEAMS, team } from "./_support";

const phone = freshPhone();
const received = () =>
  phone.api
    .callsTo("POST", "/v1/emergency/openings")
    .flatMap((c) => (c.body as { openings: { registrationId: string }[] }).openings);

it("a sign-out clears the notes before it waits for the network", async () => {
  await saveEmergency(ADULT, TEAMS());
  let seen = "";
  await signOut("local", async () => {
    seen = (await readEmergency(ADULT)).status;
  });
  expect(seen).toBe("none");
});

it("a global sign-out that fails leaves the coach signed in, with the notes", async () => {
  await saveEmergency(ADULT, TEAMS());
  const fails = jest
    .spyOn(getAuth(), "signOut")
    .mockResolvedValueOnce({ error: new Error("no connection") } as never);
  await expect(signOut("global")).rejects.toThrow();
  fails.mockRestore();
  expect((await readEmergency(ADULT)).status).toBe("ready");
});

describe("an opening the phone can't save", () => {
  it("is still sent, once", async () => {
    phone.device.disk.faults.write = /openings/;
    await recordOpening(ADULT, id(1));
    await flushOpenings(ADULT);
    await flushOpenings(ADULT);
    expect(received().map((o) => o.registrationId)).toEqual([id(1)]);
  });
});

it("an older answer arriving last doesn't bring back a player who left", async () => {
  phone.api.seed({ emergency: { teams: [team(TEAM_A, [player(1), player(2)])] } });
  const older = hold("/v1/emergency/details");
  const first = refreshEmergency(ADULT, { force: true });
  await older.reached;
  phone.api.seed({ emergency: { teams: [team(TEAM_A, [player(2)])] } });
  await refreshEmergency(ADULT, { force: true });
  older.release();
  expect(await first).toBeNull();
  const saved = await readEmergency(ADULT);
  expect(saved.status === "ready" && saved.teams[0]?.players.map((p) => p.registrationId)).toEqual([
    id(2),
  ]);
});

it("a phone that can't say whether it has a screen lock keeps what it has and saves nothing new", async () => {
  await saveEmergency(ADULT, TEAMS());
  const unsure = jest
    .spyOn(LocalAuthentication, "getEnrolledLevelAsync")
    .mockRejectedValue(new Error("unavailable") as never);
  expect((await readEmergency(ADULT)).status).toBe("ready");
  await expect(saveEmergency(ADULT, [])).rejects.toThrow();
  unsure.mockRestore();
  expect((await readEmergency(ADULT)).status).toBe("ready");
});
