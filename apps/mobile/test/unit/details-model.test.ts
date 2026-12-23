import { describe, expect, it } from "@jest/globals";
import type { ChildDetails, SeasonAnswers } from "@sm/contracts";
import {
  changesOf,
  checkDetails,
  type Edits,
  formOf,
  NO_DETAILS,
  parseSeason,
  seasonDraftOf,
  settle,
} from "@/features/registration/detailsModel";
import { requestFor } from "@/features/registration/signUpAnswers";
import {
  ADDRESS,
  CONTACT,
  childDetails,
  completeDetails,
  HEALTH,
  storedItem,
} from "../fake-api/registrations";

const asDetails = (d: ReturnType<typeof childDetails>) => d as unknown as ChildDetails;
const NONE = asDetails(childDetails());
const ALL = asDetails(completeDetails());
const ASKED = ["address", "contact_1", "health", "school"] as const;
const hidden = asDetails(
  childDetails({ hidden: { orgNames: ["Chargers"], school: true }, items: {} }),
);

describe("[047 A3] what a sign-up needs", () => {
  it("address, first contact and a health answer; the rest can be skipped", () => {
    const found = checkDetails(ASKED, NONE, NO_DETAILS);
    expect(Object.keys(found.errors).sort()).toEqual(["address", "contact_1", "health"]);
    expect(found.ok).toBe(false);
    expect(checkDetails(ASKED, ALL, NO_DETAILS)).toMatchObject({ ok: true, changes: {} });
  });

  it("'Nothing to tell' is a health answer", () => {
    const edits: Edits = { health: { version: null, form: { note: "", nothing: "true" } } };
    const found = checkDetails(["health"], NONE, { ...NO_DETAILS, edits });
    expect(found.ok).toBe(true);
    expect(found.changes.health).toEqual({ version: null, value: HEALTH });
  });

  it("[A8] a withheld address is not needed and not sent, but only while none is stored", () => {
    const typed: Edits = { address: { version: null, form: formOf("address", ADDRESS) } };
    const draft = { ...NO_DETAILS, edits: typed, withheld: true };
    const found = checkDetails(["address"], NONE, draft);
    expect(found).toMatchObject({ ok: true, withheld: true, changes: {} });
    expect(checkDetails(["address"], ALL, draft).withheld).toBe(false);
  });

  it("[A7] a hidden address and school are neither needed nor sent, and seen is null", () => {
    const typed: Edits = { address: { version: 1, form: formOf("address", ADDRESS) } };
    const found = checkDetails(["address", "school"], hidden, { ...NO_DETAILS, edits: typed });
    expect(found).toMatchObject({ ok: true, changes: {} });
    const sent = settle({ version: 2, items: ASKED }, hidden, false, {});
    // nor listed as shared: nobody shares what they can't see, or left out
    expect(sent.items).not.toContain("address");
    expect(settle({ version: 2, items: ASKED }, NONE, true, {}).items).not.toContain("address");
    expect(sent.details.seen).toEqual({
      address: null,
      contact_1: null,
      health: null,
      school: null,
    });
  });
});

describe("[047] saving a child's items", () => {
  it("sends only what differs, with the version the change began from", () => {
    const edits: Edits = {
      address: { version: 1, form: formOf("address", ADDRESS) },
      contact_1: { version: 1, form: { ...formOf("contact_1", CONTACT), name: "Jo" } },
      health: { version: 1, form: null },
      doctor: { version: null, form: { name: "", phone: "" } },
    };
    expect(changesOf(ALL, edits).items).toEqual({
      contact_1: { version: 1, value: { ...CONTACT, name: "Jo" } },
      health: { version: 1, value: null },
    });
  });

  it("refuses a half-filled answer", () => {
    const edits: Edits = { doctor: { version: null, form: { name: "Dr. Ng", phone: "12" } } };
    expect(changesOf(NONE, edits).errors.doctor).toHaveProperty("phone");
  });
});

describe("[047] season answers", () => {
  it("sends only what is asked, null when skipped", () => {
    const draft = { ...seasonDraftOf(null), jersey: "ym" as const, pants: "yl" as const };
    expect(parseSeason(["jersey", "tshirt"], draft).answers).toEqual({
      jersey: "ym",
      tshirt: null,
    });
    const last = parseSeason(["height_weight"], seasonDraftOf(null)).answers;
    expect(last).toEqual({ heightIn: null, weightLb: null });
    const again = { ...seasonDraftOf(null), heightFt: "4", heightInches: "3" };
    again.jerseyNumbers = "7, 12";
    expect(parseSeason(["height_weight", "jersey_numbers"], again).answers).toMatchObject({
      heightIn: 51,
      jerseyNumbers: [7, 12],
    });
  });

  it("starts from last time's answers", () => {
    const answers = parseSeason(["height_weight", "jersey_numbers"], seasonDraftOf(null)).answers;
    const before = { ...answers, heightIn: 51, jerseyNumbers: [7, 12] } as SeasonAnswers;
    expect(seasonDraftOf(before)).toMatchObject({
      heightFt: "4",
      heightInches: "3",
      jerseyNumbers: "7, 12",
    });
  });

  it("refuses values out of range or repeated numbers", () => {
    const draft = { ...seasonDraftOf(null), weightLb: "5", jerseyNumbers: "7, 7" };
    expect(Object.keys(parseSeason(["height_weight", "jersey_numbers"], draft).errors)).toEqual([
      "weightLb",
      "jerseyNumbers",
    ]);
  });
});

describe("[047] the retry id covers the whole request", () => {
  it("is kept only while the details are the same too", () => {
    let n = 0;
    const newId = () => `id-${++n}`;
    const base = { grade: "3" as const, divisionId: null };
    const details = settle({ version: 1, items: ASKED }, ALL, false, {}).details;
    const first = requestFor(undefined, { ...base, details }, newId);
    expect(requestFor(first, { ...base, details: { ...details } }, newId).id).toBe(first.id);
    const moved = asDetails(childDetails({ items: { health: storedItem(HEALTH, 2) } }));
    const next = settle({ version: 1, items: ASKED }, moved, false, {}).details;
    expect(requestFor(first, { ...base, details: next }, newId).id).not.toBe(first.id);
  });
});
