import type { MeResponse, Profile } from "@sm/contracts";
import type { Sql, Tx } from "../pool.js";

interface MeRow {
  auth_user_id: string;
  email: string;
  has_profile: boolean;
  first_name: string | null;
  last_name: string | null;
  phone_e164: string | null;
  age_confirmed_at: Date | null;
  admin_org_count: number;
  admin_league_count: number;
  team_count: number;
  member_org_count: number;
  receives_updates: boolean;
}

/**
 * The caller's account. `app.me()` is the one read function (data-model §7b.12); the age confirmation time
 * is read from `app.adult_private`, which RLS limits to the caller's own row.
 */
export async function getMe(tx: Tx): Promise<MeResponse | null> {
  const rows = await tx<MeRow[]>`
    select authz.current_auth_user_id() as auth_user_id, m.email, m.has_profile, m.first_name, m.last_name,
           m.phone_e164, (select p.age_confirmed_at from app.adult_private p limit 1) as age_confirmed_at,
           (select count(*)::int from authz.my_admin_area_org_ids()) as admin_org_count,
           (select count(*)::int from authz.my_league_area_ids()) as admin_league_count,
           (select count(*)::int from authz.my_team_ids_with('own_teams.read'::app.permission_key)) as team_count,
           (select count(distinct m.organization_id)::int
              from app.membership m
             where m.adult_id = authz.current_adult_id() and m.status = 'active'
               and not app.role_is_admin(m.role)) as member_org_count,
           exists (select 1 from app.membership m
                    where m.adult_id = authz.current_adult_id() and m.status = 'active'
                      and app.role_is_admin(m.role)) as receives_updates
      from app.me() m`;
  const row = rows[0];
  if (!row) return null;
  let profile: Profile | null = null;
  if (row.has_profile && row.first_name !== null && row.last_name !== null) {
    profile = {
      firstName: row.first_name,
      lastName: row.last_name,
      phone: row.phone_e164 ?? "",
      ageConfirmedAt: (row.age_confirmed_at ?? new Date(0)).toISOString(),
    };
  }
  // The Admin tab shows iff `admin.orgCount` is above zero (orgs where I hold an admin-area permission), the Teams
  // tab iff `teams.count` is; no org names (contracts/api.md, research R4).
  return {
    authUserId: row.auth_user_id,
    email: row.email,
    profile,
    admin: {
      orgCount: row.has_profile ? row.admin_org_count : 0,
      // 008b: leagues where I hold a league-area permission, like orgCount.
      leagueCount: row.has_profile ? row.admin_league_count : 0,
      // 007: admin updates go only to people holding an admin role (one that can manage staff), not to office staff.
      receivesUpdates: row.has_profile && row.receives_updates,
    },
    teams: {
      count: row.has_profile ? row.team_count : 0,
      memberOrgCount: row.has_profile ? row.member_org_count : 0,
    },
  };
}

export async function createProfile(
  tx: Tx,
  input: { firstName: string; lastName: string; phone: string; ageAttestationVersion: string },
): Promise<void> {
  await tx`select app.create_adult_profile(
    ${input.firstName}::text, ${input.lastName}::text, ${input.phone}::text, ${input.ageAttestationVersion}::text)`;
}

export async function updateProfile(
  tx: Tx,
  patch: {
    firstName?: string | undefined;
    lastName?: string | undefined;
    phone?: string | undefined;
  },
): Promise<void> {
  await tx`select app.update_adult_profile(${JSON.stringify(patch)}::text::jsonb)`;
}

/** 058: `app.accept_terms` refuses an unknown version and writes nothing on a repeat. */
export async function acceptTerms(tx: Tx, version: string): Promise<void> {
  await tx`select app.accept_terms(${version}::text)`;
}

/** `account.age_declined`: a system entry with nothing identifying. Runs as `api_service` (no user claims). */
export async function recordAgeDeclined(sql: Sql): Promise<void> {
  await sql`select app.record_system_event('account.age_declined')`;
}

export async function recordAbandonedSignups(sql: Sql, count: number): Promise<void> {
  await sql`select app.record_system_event('account.abandoned_signups_deleted',
                                           ${JSON.stringify({ count })}::text::jsonb)`;
}
