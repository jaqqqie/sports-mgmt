/**
 * 048 "Interfaces": the two answers and the openings request.
 */
import { describe, expect, it } from "vitest";
import { ActivityItem } from "../src/api/children.js";
import {
  EmergencyDetails,
  RecordOpeningsRequest,
  RecordOpeningsResponse,
} from "../src/api/emergency.js";
import * as contracts from "../src/index.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const opening = (n: number) => ({
  id: id(n),
  registrationId: id(1),
  openedAt: "2027-09-01T17:00:00.000Z",
});
const request = (openings: unknown) => RecordOpeningsRequest.safeParse({ openings }).success;

const player = {
  registrationId: id(1),
  firstName: "Ava",
  lastName: "Nguyen",
  grade: "3",
  age: 8,
  shared: true,
  health: { nothing: false, note: "Peanuts" },
  contacts: [{ name: "Kim Lee", relationship: "Aunt", phone: "+15125550177" }],
  guardians: [{ name: "Sam Nguyen", phone: "+15125550188" }],
};
const answer = (p: unknown) => ({
  teams: [
    { teamId: id(2), teamName: "Navy", orgName: "Club", lastDay: "2027-11-12", players: [p] },
  ],
});

describe("emergency contracts", () => {
  it("takes a shared player, a note not given and a family that has not shared", () => {
    expect(EmergencyDetails.safeParse(answer(player)).success).toBe(true);
    expect(EmergencyDetails.safeParse(answer({ ...player, health: null })).success).toBe(true);
    const unshared = { ...player, shared: false, health: null, contacts: [], guardians: [] };
    expect(EmergencyDetails.safeParse(answer(unshared)).success).toBe(true);
    expect(EmergencyDetails.safeParse({ teams: [] }).success).toBe(true);
  });

  it("takes up to 200 well-formed openings and no more", () => {
    expect(request([opening(5)])).toBe(true);
    expect(request(Array.from({ length: 200 }, (_, i) => opening(i)))).toBe(true);
    expect(request(Array.from({ length: 201 }, (_, i) => opening(i)))).toBe(false);
    expect(request([{ ...opening(5), id: "x" }])).toBe(false);
    expect(request([{ ...opening(5), registrationId: "x" }])).toBe(false);
    expect(request([{ ...opening(5), openedAt: "yesterday" }])).toBe(false);
    expect(RecordOpeningsResponse.safeParse({ done: [id(5)] }).success).toBe(true);
  });

  it("is exported from the package, and Activity carries the time of an opening", () => {
    expect(contracts).toHaveProperty("EmergencyDetails");
    expect(contracts).toHaveProperty("EmergencyTeam");
    expect(contracts).toHaveProperty("EmergencyPlayer");
    for (const action of ["registration.emergency_sent", "registration.emergency_opened"])
      expect(contracts.OrgAuditAction.safeParse(action).success).toBe(true);
    const item = ActivityItem.parse({
      id: "1",
      at: "2027-09-01T17:00:00.000Z",
      actor: { kind: "system" },
      action: "registration.emergency_opened",
      registration: {
        orgName: "Club",
        seasonName: "Fall 2027",
        divisionName: null,
        fromDivisionName: null,
        teamName: "Navy",
        fromTeamName: null,
        openedAt: "2027-09-01T17:00:00.000Z",
      },
    });
    expect((item.registration as { openedAt?: string }).openedAt).toBe("2027-09-01T17:00:00.000Z");
  });
});
