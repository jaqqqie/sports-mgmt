// Sets the two login passwords and the seed grant on the hosted database (called by scripts/staging/db-setup.sh).
// Passwords come from the environment and are never printed. The connection is the database owner (role postgres).
import postgres from "postgres";

const { STAGING_OWNER_DATABASE_URL, API_SERVICE_PASSWORD, SM_OPERATOR_PASSWORD } = process.env;
for (const [name, v] of Object.entries({
  STAGING_OWNER_DATABASE_URL,
  API_SERVICE_PASSWORD,
  SM_OPERATOR_PASSWORD,
})) {
  if (!v) {
    console.error(`set-roles: ${name} is not set`);
    process.exit(1);
  }
}
if (/localhost|127\.0\.0\.1/.test(STAGING_OWNER_DATABASE_URL)) {
  console.error(
    "set-roles: STAGING_OWNER_DATABASE_URL points at a local database; this script is for the hosted one",
  );
  process.exit(1);
}

const sql = postgres(STAGING_OWNER_DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
try {
  for (const [role, pw] of [
    ["api_service", API_SERVICE_PASSWORD],
    ["sm_operator", SM_OPERATOR_PASSWORD],
  ]) {
    const [{ stmt }] =
      await sql`select format('alter role %I password %L', ${role}::text, ${pw}::text) as stmt`;
    await sql.unsafe(stmt);
    console.log(`set-roles: password set for ${role}`);
  }
  // The demo seed (e2e/runner/seed-demo.ts --target staging) calls the ops.* functions as the database owner, which the
  // operator check allows for members of sm_operator (the same grant supabase/seed-roles.sql makes locally).
  await sql.unsafe("grant sm_operator to postgres with set true");
  console.log(
    "set-roles: postgres may act as sm_operator (the seed needs it; undo with: revoke sm_operator from postgres)",
  );
} finally {
  await sql.end({ timeout: 5 });
}
