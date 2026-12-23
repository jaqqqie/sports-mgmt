import type {
  ClubPage,
  ClubSearchResponse,
  ClubSeason,
  ClubSummary,
  LeagueClubsPage,
  Listing,
  SaveListingRequest,
} from "@sm/contracts";
import { SPORTS, type Sport } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";

/**
 * 046 finding a club (ADR 0028). Parents read only through the column-limited `app.*` functions (public rows only);
 * the admin's own setting is read under RLS. `sports` is cast to `text[]` so the driver returns an array.
 */

const SEARCH_PAGE = 20;

interface SummaryRow {
  kind: ClubSummary["kind"];
  id: string;
  name: string;
  city: string;
  state: string;
  sports: Sport[];
  open_season_count: number;
}

function toSummary(r: SummaryRow): ClubSummary {
  const { open_season_count, ...rest } = r;
  return { ...rest, openSeasonCount: open_season_count };
}

export async function findClubs(tx: Tx, query: string): Promise<ClubSearchResponse> {
  const rows = await tx<SummaryRow[]>`
    select kind, id, name, city, state, sports::text[] as sports, open_season_count
      from app.find_clubs(${query}::text) with ordinality f(kind, id, name, city, state, sports, open_season_count, n)
     order by n`;
  return { items: rows.slice(0, SEARCH_PAGE).map(toSummary), more: rows.length > SEARCH_PAGE };
}

type PublicRow = Pick<ClubPage, "id" | "name" | "city" | "state" | "sports">;

export async function publicClub(tx: Tx, orgId: string): Promise<ClubPage> {
  const rows = await tx<PublicRow[]>`
    select id, name, city, state, sports::text[] as sports from app.public_club(${orgId}::uuid)`;
  const club = rows[0];
  if (!club) throw ApiProblem.of("not_found");
  const seasons = await tx<ClubSeason[]>`
    select season_id as id, name, sport::text as sport, start_date::text as "startDate",
           end_date::text as "endDate", close_date::text as "closeDate", fee_cents as "feeCents", divisions, code
      from app.public_club_seasons(${orgId}::uuid) with ordinality
           s(season_id, name, sport, start_date, end_date, close_date, fee_cents, divisions, code, n)
     order by n`;
  return { ...club, seasons: [...seasons] };
}

export async function publicLeague(tx: Tx, leagueId: string): Promise<LeagueClubsPage> {
  const rows = await tx<PublicRow[]>`
    select id, name, city, state, sports::text[] as sports from app.public_league(${leagueId}::uuid)`;
  const league = rows[0];
  if (!league) throw ApiProblem.of("not_found");
  const clubs = await tx<SummaryRow[]>`
    select kind, id, name, city, state, sports::text[] as sports, open_season_count
      from app.public_league_clubs(${leagueId}::uuid) with ordinality
           f(kind, id, name, city, state, sports, open_season_count, n)
     order by n`;
  return { ...league, clubs: clubs.map(toSummary) };
}

// --- "Who can find us" ----------------------------------------------------------------------------------------

interface ListingRow {
  is_public: boolean;
  city: string | null;
  state: string | null;
  version: number;
}

function toListing(
  name: string,
  row: ListingRow | undefined,
  preview: Listing["preview"],
): Listing {
  return {
    name,
    isPublic: row?.is_public ?? false,
    city: row?.city ?? null,
    state: row?.state ?? null,
    version: row?.version ?? null,
    preview,
  };
}

/** Each sport once, in the enum's order. */
const inOrder = (sports: readonly Sport[]) => SPORTS.filter((s) => sports.includes(s));

/** What parents would see of a club now (`app.org_listing_preview`: the public reads' own rules). */
async function orgPreview(tx: Tx, orgId: string): Promise<Listing["preview"]> {
  const rows = await tx<
    { sports: Sport[]; open_seasons: Listing["preview"]["openSeasons"] }[]
  >`select sports::text[] as sports, open_seasons from app.org_listing_preview(${orgId}::uuid)`;
  return {
    sports: rows[0]?.sports ?? [],
    openSeasons: rows[0]?.open_seasons ?? [],
    publicClubCount: null,
  };
}

export async function orgListing(tx: Tx, orgId: string): Promise<Listing> {
  const org = await tx<{ name: string }[]>`
    select name from app.organization where id = ${orgId}::uuid`;
  const rows = await tx<ListingRow[]>`
    select is_public, city, state, version from app.org_listing where organization_id = ${orgId}::uuid`;
  return toListing(org[0]?.name ?? "", rows[0], await orgPreview(tx, orgId));
}

export async function leagueListing(tx: Tx, leagueId: string): Promise<Listing> {
  const league = await tx<{ name: string }[]>`
    select name from app.league where id = ${leagueId}::uuid`;
  const rows = await tx<ListingRow[]>`
    select is_public, city, state, version from app.league_listing where league_id = ${leagueId}::uuid`;
  const clubs = await tx<{ sports: Sport[] }[]>`
    select c.sports::text[] as sports
      from app.league_member_orgs(${leagueId}::uuid) m
     cross join lateral app.public_club(m.org_id) c`;
  return toListing(league[0]?.name ?? "", rows[0], {
    sports: inOrder(clubs.flatMap((c) => c.sports)),
    openSeasons: [],
    publicClubCount: clubs.length,
  });
}

export async function setOrgListing(tx: Tx, orgId: string, body: SaveListingRequest) {
  await tx`select app.set_org_listing(${orgId}::uuid, ${body.expectedVersion}::int, ${body.isPublic}::boolean,
                                      ${body.city}::text, ${body.state}::text)`;
}

export async function setLeagueListing(tx: Tx, leagueId: string, body: SaveListingRequest) {
  await tx`select app.set_league_listing(${leagueId}::uuid, ${body.expectedVersion}::int, ${body.isPublic}::boolean,
                                         ${body.city}::text, ${body.state}::text)`;
}

/** Who saved the club's listing last, and when (the audit entry's own name snapshot). */
export async function lastOrgListingChange(tx: Tx, orgId: string) {
  const rows = await tx<{ name: string | null; is_me: boolean; at: Date }[]>`
    select e.actor_display_name as name, coalesce(e.actor_adult_id = authz.current_adult_id(), false) as is_me,
           e.occurred_at as at
      from audit.entry e
     where e.action = 'org.listing_changed' and e.organization_ids @> array[${orgId}::uuid]
     order by e.id desc limit 1`;
  return toChange(rows[0]);
}

/**
 * The same for a league. When: the listing's own time. Who: its activity (a league admin reads no audit entry directly),
 * whose latest 100 entries may not reach back that far; then nobody is named.
 */
export async function lastLeagueListingChange(tx: Tx, leagueId: string) {
  const rows = await tx<{ name: string | null; is_me: boolean; at: Date }[]>`
    select a.actor_name as name, coalesce(a.actor_is_me, false) as is_me, l.updated_at as at
      from app.league_listing l
      left join lateral (select x.actor_name, x.actor_is_me
                           from app.league_activity(l.league_id, null, null, 100) x
                          where x.action = 'league.listing_changed'
                          order by x.occurred_at desc, x.entry_id desc limit 1) a on true
     where l.league_id = ${leagueId}::uuid`;
  return toChange(rows[0]);
}

export function toChange(r: { name: string | null; is_me: boolean; at: Date } | undefined) {
  return {
    changedBy: r?.name ? { name: r.name, isMe: r.is_me } : null,
    changedAt: (r?.at ?? new Date()).toISOString(),
  };
}
