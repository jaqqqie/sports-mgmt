/**
 * 009 (specs/009-registration T013): the registration endpoints of the fake API (contracts/api.md "Endpoints"), as a wrapper around `createFakeApi()`,
 * the way `leagues-fixtures.ts` does it, so `fake-api/index.ts` stays untouched until the mobile lane (T017) folds this area in.
 *
 * World (`registrationApi(world, init)`): the org-side season is the first season of `world.admin.seasons[orgId]` (the caller passes `regSeasonWorld()`);
 * the guardian side is `init.link` (what POST /v1/registration-links/lookup answers for `init.code`) plus `init.children` and `init.rows`.
 * Controls: `api.reg` (state, `requests`, `fail`). Handlers answer what the real API answers, including 409 `edit_conflict` with `{changedBy, changedAt}` and
 * no `current` for registration writes and with `current` for window writes, and 410/404 as the contract says.
 */
import type { FakeApi, FakeWorld } from "../_helpers";
import { newApi } from "../_support";
import { DID, ORG1, SID, season, seasonsWorld } from "../seasons-support";

export const CODE = "AbCdEfGhIjKlMnOpQrStUv";
export const LINK = `sportsmgmt://r#c=${CODE}`;
export const WORDING = "registration.sharing.v3";
export const ORG_NAME = "Boerne Youth Chargers";
export const REG = {
  leo: "c1111111-0000-4000-8000-000000000001",
  sofia: "c2222222-0000-4000-8000-000000000002",
  mia: "c3333333-0000-4000-8000-000000000003",
  regLeo: "a1000000-0000-4000-8000-000000000001",
  regSofia: "a1000000-0000-4000-8000-000000000002",
  regMia: "a1000000-0000-4000-8000-000000000003",
} as const;
const AT = "2027-06-01T15:00:00.000Z";
const ADMIN = { name: "Dana Whitfield", isMe: false };

/** The spec's four divisions in FR-008 order (ids DID(1..4)). */
export const DIVS = [
  { id: DID(1), name: "K–2nd", basis: "grade", rangeFrom: 0, rangeTo: 2, weightLimitLb: 75 },
  { id: DID(2), name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  { id: DID(3), name: "5th", basis: "grade", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
  { id: DID(4), name: "6th", basis: "grade", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
] as const;

/** The org's world with Fall 2027 (SID.fall27) holding the four divisions above. */
export const regSeasonWorld = () =>
  seasonsWorld({
    org1: [
      season({
        id: SID.fall27,
        name: "Fall 2027",
        divisions: DIVS.map((d) => ({
          ...d,
          noTeamCount: null,
          version: 1,
          updatedAt: AT,
          updatedBy: null,
          teams: [],
          teamCount: 0,
          archivedTeamCount: 0,
          can: { addTeam: true, edit: true, remove: true },
        })) as never,
      }),
    ],
  });

export const guardianId = (i: number) => `9a000000-0000-4000-8000-00000000000${i + 1}`;

export interface Guardian {
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  isRegistrant: boolean;
}
export interface Row {
  id: string;
  childId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  ageOnAsOf: number;
  grade: string;
  divisionId: string | null;
  guardians: Guardian[];
  registeredBy: { name: string; isMe: boolean };
  registeredAt: string;
  version: number;
  status: "active" | "withdrawn" | "removed";
}
export const PRIYA: Guardian = {
  firstName: "Priya",
  lastName: "Ortega",
  phone: "+14155550101",
  email: "priya@example.test",
  isRegistrant: true,
};
export const SAM: Guardian = {
  firstName: "Sam",
  lastName: "Ortega",
  phone: "+14155550102",
  email: "sam@example.test",
  isRegistrant: false,
};
export const row = (
  over: Partial<Row> & Pick<Row, "id" | "childId" | "firstName" | "lastName">,
): Row => ({
  dateOfBirth: "2018-03-14",
  ageOnAsOf: 9,
  grade: "3",
  divisionId: DIVS[1].id,
  guardians: [PRIYA, SAM],
  registeredBy: { name: "Priya Ortega", isMe: false },
  registeredAt: AT,
  version: 1,
  status: "active",
  ...over,
});

export interface RegState {
  /** Window state of the org's season. */
  window: {
    state: "not_opened" | "open" | "closed";
    closedReason: string | null;
    closeDate: string | null;
    version: number | null;
  };
  /** Registrations of the org's season (any status). */
  rows: Row[];
  /** The link page POST /v1/registration-links/lookup answers for CODE (`children` are rebuilt from `rows` unless `fixedChildren`). */
  link: Record<string, unknown>;
  /** The caller's children for the link page (id, names, age, guardians). */
  children: {
    id: string;
    firstName: string;
    lastName: string;
    preferredName: string | null;
    ageOnAsOf: number;
    guardians: { firstName: string; lastName: string; isMe: boolean }[];
  }[];
  /** GET /v1/children/{id}/details by child (047); a child not listed has everything a sign-up needs. */
  details: Record<string, ReturnType<typeof childDetails>>;
  /** The Seasons card of each child: items as the API sends them (`can.withdraw` is the caller's to set). */
  childItems: Record<string, Record<string, unknown>[]>;
  /** POST /v1/registrations bodies, withdraw ids, division and remove bodies, window bodies, in order. */
  requests: { path: string; body: unknown }[];
  /** `withdraw` answers 409 season_started while true. */
  seasonStarted: boolean;
  /** `register` answers 409 registration_closed while true. */
  closedNow: boolean;
  /** Reshape the card the season page gets: `() => null` = a caller without the read permission; `can` overrides = no manage permission. */
  card?: (card: Record<string, unknown>) => Record<string, unknown> | null;
}

export type RegistrationApi = FakeApi & { reg: RegState };

const reply = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const err = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  reply(status, { error: { code, message: "fake", ...extra } });

export function openLinkPage(over: Record<string, unknown> = {}) {
  return {
    state: "open",
    orgName: ORG_NAME,
    season: {
      name: "Fall 2027",
      sport: "tackle_football",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    },
    closeDate: "2027-07-15",
    divisions: DIVS.map((d) => ({ ...d })),
    // 013: null = no fee (today's "outside the app" line); `{ amountCents, cardPayments }` shows the Season fee card.
    fee: null,
    children: [],
    // 047: what the season asks; a test that needs more sets its own.
    questions: { version: 0, items: ["address", "contact_1", "health"] },
    // 049: no papers to sign unless a test asks for some.
    waivers: [],
    ...over,
  };
}

const item = <T>(value: T, version = 1) => ({ value, version, confirmedAt: AT });
export const ADDRESS = {
  line1: "214 Cibolo Trail",
  line2: null,
  city: "Boerne",
  state: "TX",
  zip: "78006",
};
export const CONTACT = { name: "Grace Lin", relationship: "neighbor", phone: "+18305550163" };
export const HEALTH = { nothing: true, note: null };
export const storedItem = item;

/** A child's details as the API sends them; nothing stored unless given. */
export function childDetails(over: Record<string, unknown> = {}) {
  const { items, ...rest } = over as { items?: Record<string, unknown> };
  return {
    items: {
      address: null,
      contact_1: null,
      contact_2: null,
      health: null,
      doctor: null,
      insurance: null,
      school: null,
      ...items,
    },
    hidden: null,
    hiddenFrom: [],
    seenBy: [],
    last: null,
    ...rest,
  };
}
/** Holds the answers to PUTs until released: a save on a weak signal. */
export function holdPuts(a: RegistrationApi): () => void {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const api = a as unknown as { handle(i: unknown, o?: { method?: string }): Promise<unknown> };
  const inner = api.handle.bind(api);
  api.handle = async (input, init) => {
    const res = await inner(input, init);
    if (init?.method === "PUT") await held;
    return res;
  };
  return () => release();
}
/** Everything a sign-up needs already stored: step 3 is one press. */
export const completeDetails = () =>
  childDetails({
    items: { address: item(ADDRESS), contact_1: item(CONTACT), health: item(HEALTH) },
  });
export const leoChild = (over: Record<string, unknown> = {}) => ({
  id: REG.leo,
  firstName: "Leo",
  lastName: "Ortega",
  preferredName: null,
  ageOnAsOf: 9,
  registration: null,
  guardians: [
    { firstName: "Priya", lastName: "Ortega", isMe: true },
    { firstName: "Sam", lastName: "Ortega", isMe: false },
  ],
  ...over,
});
export const sofiaChild = (over: Record<string, unknown> = {}) => ({
  id: REG.sofia,
  firstName: "Sofia",
  lastName: "Ortega",
  preferredName: null,
  ageOnAsOf: 10,
  registration: null,
  guardians: [
    { firstName: "Priya", lastName: "Ortega", isMe: true },
    { firstName: "Sam", lastName: "Ortega", isMe: false },
  ],
  ...over,
});

export function registrationApi(
  world: Partial<FakeWorld>,
  init: {
    window?: Partial<RegState["window"]>;
    rows?: Row[];
    link?: Record<string, unknown>;
    childItems?: RegState["childItems"];
    details?: RegState["details"];
  } = {},
): RegistrationApi {
  const base = newApi(world) as unknown as FakeApi & {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = base.handle.bind(base);
  const reg: RegState = {
    window: {
      state: "open",
      closedReason: null,
      closeDate: "2027-07-15",
      version: 1,
      ...init.window,
    },
    rows: init.rows ?? [],
    link: init.link ?? openLinkPage({ children: [leoChild(), sofiaChild()] }),
    children: [],
    childItems: init.childItems ?? {},
    details: init.details ?? {},
    requests: [],
    seasonStarted: false,
    closedNow: false,
  };
  const active = () => reg.rows.filter((r) => r.status === "active");
  const divOf = (id: string | null) => DIVS.find((d) => d.id === id) ?? null;
  const rowDto = (r: Row) => ({
    id: r.id,
    child: { firstName: r.firstName, lastName: r.lastName },
    grade: r.grade,
    guardianNames: r.guardians.map((g) => `${g.firstName} ${g.lastName}`),
    registeredAt: r.registeredAt,
    outsideRange: outside(divOf(r.divisionId), r.grade),
    team: null, // 010: this fake puts nobody on a team (fake-api/rosters.ts does)
  });
  const gradeNo = (g: string) => (g === "k" ? 0 : /^\d+$/.test(g) ? Number(g) : null);
  const outside = (d: (typeof DIVS)[number] | null, grade: string) => {
    if (!d) return false;
    const n = gradeNo(grade);
    return n === null || n < d.rangeFrom || n > d.rangeTo;
  };
  const recommended = (grade: string) =>
    DIVS.filter((d) => !outside(d, grade)).map((d) => ({ id: d.id, name: d.name }));
  const windowCard = () => {
    const w = reg.window;
    const n = active().length;
    return {
      state: w.state,
      closedReason: w.state === "closed" ? (w.closedReason ?? "admin") : null,
      closeDate: w.closeDate,
      link: w.state === "not_opened" ? null : LINK,
      shareLine: w.state === "not_opened" ? null : `Register for ${ORG_NAME} Fall 2027`,
      registeredCount: n,
      needsDivisionCount: active().filter((r) => r.divisionId === null).length,
      version: w.version,
      updatedAt: AT,
      updatedBy: w.version === null ? null : ADMIN,
      can: {
        open: w.state !== "open",
        close: w.state === "open",
        changeCloseDate: w.state === "open",
        share: w.state === "open",
        seeRegistrations: w.state !== "not_opened" || n > 0,
      },
    };
  };
  const seasonBody = async () => {
    const res = (await inner(`http://fake/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`, {})) as {
      json(): Promise<Record<string, unknown>>;
    };
    const page = await res.json();
    const divisions = (page.divisions as { id: string }[]).map((d) => ({
      ...d,
      registeredCount: active().filter((r) => r.divisionId === d.id).length,
    }));
    const card = reg.card ? reg.card(windowCard()) : windowCard();
    return {
      ...page,
      divisions:
        card === null ? divisions.map((d) => ({ ...d, registeredCount: null })) : divisions,
      registration: card,
    };
  };
  const conflictNow = () => ({ changedBy: ADMIN, changedAt: AT });

  // `api.fail(...)` for the registration paths: this wrapper answers them before the base fake sees the request, so it keeps its own
  // list (same arguments and the same reply shape as the base's).
  const failures: {
    method: string;
    path: string | RegExp;
    failure: "network" | { status: number; code: string; fields?: Record<string, string> };
    left: number;
  }[] = [];
  base.fail = ((method: string, path: string | RegExp, failure: never, times = 1) => {
    failures.push({ method, path, failure, left: times });
  }) as typeof base.fail;
  const matchesPath = (full: string, want: string | RegExp) =>
    typeof want === "string"
      ? full === want || full.split("?")[0] === want
      : want.test(full) || want.test(full.split("?")[0] as string);

  base.handle = async (input: unknown, opts: { method?: string; body?: unknown } = {}) => {
    const method = (opts.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const path = url.pathname;
    const body = typeof opts.body === "string" ? JSON.parse(opts.body) : undefined;
    const hit = failures.find(
      (f) => f.left > 0 && f.method === method && matchesPath(`${path}${url.search}`, f.path),
    );
    if (hit) {
      hit.left -= 1;
      if (hit.failure === "network") throw new TypeError("Network request failed");
      const { status, code, fields } = hit.failure;
      return reply(status, {
        error: {
          code,
          message: "fake",
          ...(fields ? { fields } : null),
          ...(code === "edit_conflict" ? { conflict: conflictNow() } : null),
        },
      });
    }
    const seasonBase = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`;
    const mine = (p: string) => path === `${seasonBase}${p}`;
    const record = () => reg.requests.push({ path: `${method} ${path}`, body });
    // --- guardian side
    if (method === "POST" && path === "/v1/registration-links/lookup") {
      record();
      if ((body as { code?: string })?.code !== CODE) return reply(200, { state: "invalid" });
      return reply(200, reg.link);
    }
    if (method === "POST" && path === "/v1/registrations") {
      record();
      if (reg.closedNow) return err(409, "registration_closed");
      const b = body as { id: string; childId: string; grade: string; divisionId: string | null };
      // ADR 0014: the same id again answers with the same registration.
      if (reg.rows.some((r) => r.id === b.id && r.childId === b.childId))
        return reply(200, { registrationId: b.id, childId: b.childId });
      if (reg.rows.some((r) => r.childId === b.childId && r.status === "active"))
        return err(409, "already_registered");
      reg.rows.push(
        row({
          id: b.id,
          childId: b.childId,
          firstName: "Leo",
          lastName: "Ortega",
          grade: b.grade,
          divisionId: b.divisionId,
          registeredBy: { name: "Priya Ortega", isMe: true },
        }),
      );
      return reply(201, { registrationId: b.id, childId: b.childId });
    }
    const det = /^\/v1\/children\/([^/]+)\/details$/.exec(path);
    if (det) {
      const id = det[1] as string;
      const current = reg.details[id] ?? completeDetails();
      reg.details[id] = current;
      if (method === "GET") return reply(200, current);
      record();
      const changes = (
        body as { items: Record<string, { version: number | null; value: unknown }> }
      ).items;
      const items = current.items as Record<string, ReturnType<typeof item> | null>;
      for (const [key, change] of Object.entries(changes))
        if ((items[key]?.version ?? null) !== change.version)
          return err(409, "edit_conflict", {
            conflict: conflictNow(),
            fields: { details: "changed" },
          });
      for (const [key, change] of Object.entries(changes))
        items[key] = change.value === null ? null : item(change.value, (change.version ?? 0) + 10);
      return reply(200, current);
    }
    const childReg = /^\/v1\/children\/([^/]+)\/registrations$/.exec(path);
    if (method === "GET" && childReg) {
      const id = childReg[1] as string;
      const items = reg.childItems[id];
      if (!items) return err(404, "not_found");
      return reply(200, { items });
    }
    const wd = /^\/v1\/children\/([^/]+)\/registrations\/([^/]+)\/withdraw$/.exec(path);
    if (method === "POST" && wd) {
      record();
      if (reg.seasonStarted) return err(409, "season_started");
      const id = wd[2] as string;
      const cid = wd[1] as string;
      reg.childItems[cid] = (reg.childItems[cid] ?? []).filter((i) => i.id !== id);
      const r = reg.rows.find((x) => x.id === id);
      if (r) r.status = "withdrawn";
      return reply(204);
    }
    // --- admin side
    if (method === "GET" && path === seasonBase) return reply(200, await seasonBody());
    if (method === "POST" && mine("/registration/open")) {
      record();
      const b = body as { expectedVersion: number | null; closeDate: string | null };
      if (b.expectedVersion !== reg.window.version)
        return err(409, "edit_conflict", {
          conflict: { ...conflictNow(), current: await seasonBody() },
        });
      reg.window = {
        state: "open",
        closedReason: null,
        closeDate: b.closeDate,
        version: (reg.window.version ?? 0) + 1,
      };
      return reply(200, await seasonBody());
    }
    if (method === "POST" && mine("/registration/close")) {
      record();
      if ((body as { expectedVersion: number | null }).expectedVersion !== reg.window.version)
        return err(409, "edit_conflict", {
          conflict: { ...conflictNow(), current: await seasonBody() },
        });
      reg.window = {
        ...reg.window,
        state: "closed",
        closedReason: "admin",
        version: (reg.window.version ?? 0) + 1,
      };
      return reply(200, await seasonBody());
    }
    if (method === "POST" && mine("/registration/close-date")) {
      record();
      const b = body as { expectedVersion: number; closeDate: string | null };
      if (b.expectedVersion !== reg.window.version)
        return err(409, "edit_conflict", {
          conflict: { ...conflictNow(), current: await seasonBody() },
        });
      reg.window = {
        ...reg.window,
        closeDate: b.closeDate,
        version: (reg.window.version ?? 0) + 1,
      };
      return reply(200, await seasonBody());
    }
    if (method === "GET" && mine("/registrations")) {
      const act = active();
      const needs = act.filter((r) => r.divisionId === null);
      return reply(200, {
        season: { id: SID.fall27, name: "Fall 2027", ageAsOf: "2027-09-01" },
        orgName: ORG_NAME,
        needsDivision: needs.map(rowDto),
        divisions: DIVS.map((d) => ({
          division: { ...d },
          rows: act.filter((r) => r.divisionId === d.id).map(rowDto),
          noTeamCount: act.filter((r) => r.divisionId === d.id).length,
        })),
        total: act.length,
        noTeamTotal: act.length,
      });
    }
    const one = new RegExp(`^${seasonBase}/registrations/([^/]+)(/division|/remove)?$`).exec(path);
    if (one) {
      const r = reg.rows.find((x) => x.id === one[1]);
      const detail = () => {
        const x = r as Row;
        return {
          id: x.id,
          version: x.version,
          season: { id: SID.fall27, name: "Fall 2027", ageAsOf: "2027-09-01", archived: false },
          orgName: ORG_NAME,
          child: {
            firstName: x.firstName,
            lastName: x.lastName,
            dateOfBirth: x.dateOfBirth,
            ageOnAsOf: x.ageOnAsOf,
          },
          grade: x.grade,
          division: x.divisionId ? { ...divOf(x.divisionId) } : null,
          outsideRange: outside(divOf(x.divisionId), x.grade),
          recommended: recommended(x.grade),
          guardians: x.guardians.map((g, i) => ({ id: guardianId(i), ...g })),
          details: null,
          registeredBy: x.registeredBy,
          registeredAt: x.registeredAt,
          divisions: DIVS.map((d) => ({ id: d.id, name: d.name })),
          updatedAt: AT,
          updatedBy: null,
          team: null,
          teamChoices: [],
          can: {
            place: true,
            remove: true,
            setTeam: x.divisionId !== null,
            openPrivate: false,
            seeWaivers: false,
            hideAddress: false,
          },
        };
      };
      if (r?.status !== "active") return err(410, "gone");
      if (method === "GET" && !one[2]) return reply(200, detail());
      if (method === "POST" && one[2] === "/division") {
        record();
        const b = body as { expectedVersion: number; divisionId: string };
        if (b.expectedVersion !== r.version)
          return err(409, "edit_conflict", { conflict: conflictNow() });
        if (!divOf(b.divisionId)) return err(410, "gone", { fields: { divisionId: "gone" } });
        r.divisionId = b.divisionId;
        r.version += 1;
        return reply(200, detail());
      }
      if (method === "POST" && one[2] === "/remove") {
        record();
        if ((body as { expectedVersion: number }).expectedVersion !== r.version)
          return err(409, "edit_conflict", { conflict: conflictNow() });
        r.status = "removed";
        return reply(204);
      }
    }
    return inner(input, opts);
  };
  return Object.assign(base, { reg });
}
