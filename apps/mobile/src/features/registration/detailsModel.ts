/**
 * The logic of the 047 forms: text fields to values and back, what changed, what is required, and what a sign-up sends. Pure.
 * Values are sensitive: nothing here logs, and no error carries one.
 */
import type {
  ChildDetails,
  RegisterDetails,
  SaveChildDetailsRequest,
  SeasonAnswers,
} from "@sm/contracts";
import {
  CHILD_ITEMS,
  type ChildItem,
  isChildItem,
  normalizePhone,
  type SignupItem,
  type Size,
  type VolunteerRole,
} from "@sm/domain";
import { US_STATES } from "@/features/clubs/listingForm";
import { formatPhoneForInput } from "@/forms/phone";
import { DETAILS, FIELD_ERRORS } from "./detailsWording";

export type ItemForm = Readonly<Record<string, string>>;
/** One item being changed. `version`: what was stored when the change began (null: nothing). `form` null: remove it. */
export type Edit = { version: number | null; form: ItemForm | null };
export type Edits = Readonly<Partial<Record<ChildItem, Edit>>>;
export type FieldErrors = Readonly<Record<string, string>>;
export type ItemErrors = Readonly<Partial<Record<ChildItem, FieldErrors>>>;

type Stored = ChildDetails["items"][ChildItem];
type Value = NonNullable<Stored>["value"];

export const ITEM_FIELDS: Record<ChildItem, readonly string[]> = {
  address: ["line1", "line2", "city", "state", "zip"],
  contact_1: ["name", "relationship", "phone"],
  contact_2: ["name", "relationship", "phone"],
  health: ["note"],
  doctor: ["name", "phone"],
  insurance: ["company", "policyNumber"],
  school: ["school", "district"],
};
const OPTIONAL_FIELDS: ReadonlySet<string> = new Set(["line2", "district"]);

export function formOf(item: ChildItem, value: Value | null): ItemForm {
  const v = (value ?? {}) as Record<string, unknown>;
  const form: Record<string, string> = {};
  for (const f of ITEM_FIELDS[item]) {
    const raw = typeof v[f] === "string" ? (v[f] as string) : "";
    form[f] = f === "phone" && raw ? formatPhoneForInput(raw) : raw;
  }
  if (item === "health") form.nothing = v.nothing === true ? "true" : "";
  return form;
}

/** `value` null: left blank. */
export function parseItem(
  item: ChildItem,
  form: ItemForm,
): { value: Value | null; errors: FieldErrors | null } {
  const text = (f: string) => (form[f] ?? "").trim();
  if (item === "health") {
    if (form.nothing === "true") return { value: { nothing: true, note: null }, errors: null };
    const note = text("note");
    return { value: note ? { nothing: false, note } : null, errors: null };
  }
  const fields = ITEM_FIELDS[item];
  if (fields.every((f) => text(f) === "")) return { value: null, errors: null };
  const errors: Record<string, string> = {};
  const out: Record<string, string | null> = {};
  for (const f of fields) {
    const raw = text(f);
    out[f] = raw === "" && OPTIONAL_FIELDS.has(f) ? null : raw;
    if (raw === "") {
      if (!OPTIONAL_FIELDS.has(f)) errors[f] = FIELD_ERRORS.required;
    } else if (f === "phone") {
      const phone = normalizePhone(raw);
      if (phone.ok) out[f] = phone.e164;
      else errors[f] = FIELD_ERRORS.phone;
    } else if (f === "state") {
      out[f] = raw.toUpperCase();
      if (!US_STATES.has(raw.toUpperCase())) errors[f] = FIELD_ERRORS.state;
    } else if (f === "zip" && !/^\d{5}(-\d{4})?$/.test(raw)) errors[f] = FIELD_ERRORS.zip;
  }
  return Object.keys(errors).length > 0
    ? { value: null, errors }
    : { value: out as unknown as Value, errors: null };
}

export function summaryOf(item: ChildItem, value: Value): string {
  const v = value as Record<string, unknown>;
  const s = (f: string) => (typeof v[f] === "string" ? (v[f] as string) : "");
  const join = (parts: string[], by: string) => parts.filter(Boolean).join(by);
  switch (item) {
    case "address":
      return join([s("line1"), s("line2"), s("city"), `${s("state")} ${s("zip")}`], ", ");
    case "contact_1":
    case "contact_2":
      return join(
        [join([s("name"), s("relationship")], ", "), formatPhoneForInput(s("phone"))],
        " · ",
      );
    case "health":
      return v.nothing === true ? DETAILS.nothing : s("note");
    case "doctor":
      return join([s("name"), formatPhoneForInput(s("phone"))], " · ");
    case "insurance":
      return join([s("company"), s("policyNumber")], " · ");
    case "school":
      return join([s("school"), s("district")], " · ");
  }
}

export const hiddenItem = (details: ChildDetails, item: ChildItem): boolean =>
  details.hidden !== null && (item === "address" || (item === "school" && details.hidden.school));

const same = (item: ChildItem, a: Value, b: Value): boolean => {
  const x = formOf(item, a);
  const y = formOf(item, b);
  return Object.keys(x).every((k) => x[k] === y[k]);
};

/** What a save would send: only the items that differ from what is stored. */
export function changesOf(
  details: ChildDetails,
  edits: Edits,
  asked: readonly ChildItem[] = CHILD_ITEMS,
): { items: SaveChildDetailsRequest["items"]; errors: ItemErrors } {
  const items: Record<string, unknown> = {};
  const errors: Partial<Record<ChildItem, FieldErrors>> = {};
  for (const item of asked) {
    const edit = edits[item];
    if (!edit || hiddenItem(details, item)) continue;
    const stored = details.items[item];
    const parsed = edit.form ? parseItem(item, edit.form) : { value: null, errors: null };
    if (parsed.errors) errors[item] = parsed.errors;
    else if (parsed.value === null) {
      if (stored) items[item] = { version: edit.version, value: null };
    } else if (!stored || !same(item, parsed.value, stored.value)) {
      items[item] = { version: edit.version, value: parsed.value };
    }
  }
  return { items: items as SaveChildDetailsRequest["items"], errors };
}

/** True while leaving would lose something. */
export function editsDiffer(details: ChildDetails, edits: Edits): boolean {
  const { items, errors } = changesOf(details, edits);
  return Object.keys(items).length > 0 || Object.keys(errors).length > 0;
}

/** After a conflict: the typed values stay, on top of what is stored now. */
export function rebase(details: ChildDetails, edits: Edits): Edits {
  const out: Partial<Record<ChildItem, Edit>> = {};
  for (const item of CHILD_ITEMS) {
    const edit = edits[item];
    if (edit && !hiddenItem(details, item))
      out[item] = { ...edit, version: details.items[item]?.version ?? null };
  }
  return out;
}

/** After a save: what was typed while it was on its way, on top of what is stored now. Nothing typed is ever dropped. */
export function unsent(sent: Edits, now: Edits, stored: ChildDetails): Edits {
  const later: Partial<Record<ChildItem, Edit>> = {};
  for (const item of CHILD_ITEMS) {
    const edit = now[item];
    if (edit && edit !== sent[item]) later[item] = edit;
  }
  return rebase(stored, later);
}

/** The items being changed that someone else has saved since. */
export const movedSince = (
  details: ChildDetails,
  seen: Partial<Record<ChildItem, number | null>>,
): ChildItem[] =>
  CHILD_ITEMS.filter(
    (i) => i in seen && !hiddenItem(details, i) && (details.items[i]?.version ?? null) !== seen[i],
  );

// --- Season answers ---

export type SeasonDraft = {
  jersey: Size | "";
  pants: Size | "";
  tshirt: Size | "";
  shorts: Size | "";
  headIn: string;
  heightFt: string;
  heightInches: string;
  weightLb: string;
  tackleSeasons: string;
  jerseyNumbers: string;
  volunteer: readonly VolunteerRole[];
  siblings: "" | "yes" | "no";
};

export function seasonDraftOf(a: SeasonAnswers | null | undefined): SeasonDraft {
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const height = a?.heightIn ?? null;
  return {
    jersey: a?.jersey ?? "",
    pants: a?.pants ?? "",
    tshirt: a?.tshirt ?? "",
    shorts: a?.shorts ?? "",
    headIn: n(a?.headIn),
    heightFt: height === null ? "" : String(Math.floor(height / 12)),
    heightInches: height === null ? "" : String(height % 12),
    weightLb: n(a?.weightLb),
    tackleSeasons: n(a?.tackleSeasons),
    jerseyNumbers: a?.jerseyNumbers?.join(", ") ?? "",
    volunteer: a?.volunteer ?? [],
    siblings:
      a?.siblingsTogether === true ? "yes" : a?.siblingsTogether === false ? "no" : ("" as const),
  };
}

const inRange = (raw: string, min: number, max: number, pattern: RegExp): number | null => {
  const n = Number(raw);
  return pattern.test(raw) && n >= min && n <= max ? n : null;
};

/** Every answer the season asks, null = skipped; nothing it doesn't ask. `errors` is keyed by answer. */
export function parseSeason(
  items: readonly SignupItem[],
  draft: SeasonDraft,
): { answers: RegisterDetails["answers"]; errors: Record<string, string> } {
  const answers: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const number = (key: string, raw: string, min: number, max: number, pattern = /^\d+$/) => {
    const text = raw.trim();
    const n = text === "" ? null : inRange(text, min, max, pattern);
    if (text !== "" && n === null) errors[key] = FIELD_ERRORS.number;
    answers[key] = n;
  };
  const has = (i: SignupItem) => items.includes(i);
  for (const key of ["jersey", "pants", "tshirt", "shorts"] as const)
    if (has(key)) answers[key] = draft[key] || null;
  if (has("helmet")) number("headIn", draft.headIn, 15, 30, /^\d+(\.\d)?$/);
  if (has("height_weight")) {
    const ft = draft.heightFt.trim();
    const inches = draft.heightInches.trim();
    const bad = (ft !== "" && !/^\d$/.test(ft)) || (inches !== "" && !/^\d{1,2}$/.test(inches));
    const total = bad ? "x" : ft + inches === "" ? "" : String(Number(ft) * 12 + Number(inches));
    number("heightIn", total, 24, 90);
    number("weightLb", draft.weightLb, 20, 400);
  }
  if (has("tackle")) number("tackleSeasons", draft.tackleSeasons, 0, 15);
  if (has("jersey_numbers")) {
    const parts = draft.jerseyNumbers.split(/[\s,]+/).filter(Boolean);
    const numbers = parts.map((p) => inRange(p, 0, 99, /^\d+$/));
    const ok =
      numbers.length <= 3 && !numbers.includes(null) && new Set(numbers).size === numbers.length;
    if (!ok) errors.jerseyNumbers = FIELD_ERRORS.jerseyNumbers;
    answers.jerseyNumbers = ok && numbers.length > 0 ? numbers : null;
  }
  if (has("volunteer"))
    answers.volunteer = draft.volunteer.length > 0 ? [...draft.volunteer] : null;
  if (has("siblings"))
    answers.siblingsTogether = draft.siblings === "" ? null : draft.siblings === "yes";
  return { answers: answers as RegisterDetails["answers"], errors };
}

// --- The sign-up ---

/** What the parent has done on step 3 for one child. Never stored on the phone. */
export type DetailsDraft = {
  edits: Edits;
  season: Readonly<Partial<SeasonDraft>>;
  withheld: boolean;
};
export const NO_DETAILS: DetailsDraft = { edits: {}, season: {}, withheld: false };

export const touched = (d: DetailsDraft): boolean =>
  d.withheld || Object.keys(d.edits).length > 0 || Object.keys(d.season).length > 0;

export const seasonOf = (details: ChildDetails, draft: DetailsDraft): SeasonDraft => ({
  ...seasonDraftOf(details.last?.answers),
  ...draft.season,
});

/** "Don't enter it here" is offered only while no address is stored and none is hidden. */
export const canWithhold = (details: ChildDetails): boolean =>
  details.hidden === null && details.items.address === null;

export const askedChildItems = (items: readonly SignupItem[]): ChildItem[] =>
  items.filter((i): i is ChildItem => isChildItem(i));

/** Step 3's Continue: what is wrong, and what to save first. */
export function checkDetails(
  items: readonly SignupItem[],
  details: ChildDetails,
  draft: DetailsDraft,
) {
  const withheld = draft.withheld && canWithhold(details);
  const asked = askedChildItems(items).filter((i) => !(i === "address" && withheld));
  const changes = changesOf(details, draft.edits, asked);
  const errors: Partial<Record<ChildItem, FieldErrors>> = { ...changes.errors };
  for (const item of ["address", "contact_1", "health"] as const) {
    if (!asked.includes(item) || errors[item] || hiddenItem(details, item)) continue;
    const change = changes.items[item];
    const value = change ? change.value : details.items[item]?.value;
    if (!value) errors[item] = { _: DETAILS.requiredItem };
  }
  const season = parseSeason(items, seasonOf(details, draft));
  return {
    errors: errors as ItemErrors,
    seasonErrors: season.errors,
    changes: changes.items,
    answers: season.answers,
    withheld,
    ok: Object.keys(errors).length === 0 && Object.keys(season.errors).length === 0,
  };
}

/** What a sign-up sends, with the items its sharing words list: not one that is hidden from this parent or left out. `seen`: the versions shown, null when none or hidden. */
export type Settled = { items: readonly SignupItem[]; details: RegisterDetails };

export function settle(
  questions: { version: number; items: readonly SignupItem[] },
  details: ChildDetails,
  withheld: boolean,
  answers: RegisterDetails["answers"],
): Settled {
  const seen: Partial<Record<ChildItem, number | null>> = {};
  for (const item of askedChildItems(questions.items))
    seen[item] = hiddenItem(details, item) ? null : (details.items[item]?.version ?? null);
  return {
    items: questions.items.filter(
      (i) => !(isChildItem(i) && hiddenItem(details, i)) && !(i === "address" && withheld),
    ),
    details: { questionsVersion: questions.version, seen, addressWithheld: withheld, answers },
  };
}
