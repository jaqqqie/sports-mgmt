import { createClient } from "@supabase/supabase-js";

/**
 * The ONLY use of SUPABASE_SECRET_KEY in the API (data-model §1, ADR 0004): the Auth Admin API, to delete
 * an auth user (under-18 sign-up, abandoned sign-up sweep). It is never used for SQL.
 * Errors carry no message from the service (it can include the user's address).
 */
export interface AuthAdmin {
  deleteUser(userId: string): Promise<void>;
  /** The adult's gotrue MFA factors (ids and status only; research R7 stale-factor cleanup). */
  listFactors(userId: string): Promise<{ id: string; status: string }[]>;
  /** Deletes one factor; already gone is success. Used by resets (research R7). */
  deleteFactor(userId: string, factorId: string): Promise<void>;
}

/** Listing is only for the abandoned sign-up sweep; request handlers only ever need `AuthAdmin`. */
export interface AuthUserDirectory {
  /** One page (1-based) of auth users: id and creation time only, never the address. */
  listUsers(page: number, perPage: number): Promise<{ id: string; createdAt: Date }[]>;
}

export class AuthAdminError extends Error {
  constructor() {
    super("auth admin request failed");
    this.name = "AuthAdminError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAuthAdmin(opts: {
  supabaseUrl: string;
  secretKey: string;
}): AuthAdmin & AuthUserDirectory {
  const client = createClient(opts.supabaseUrl, opts.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async deleteUser(userId) {
      if (!UUID.test(userId)) throw new AuthAdminError();
      const { error } = await client.auth.admin.deleteUser(userId);
      // 404 means it is already gone, which is the state we want.
      if (error && error.status !== 404) throw new AuthAdminError();
    },
    async listFactors(userId) {
      if (!UUID.test(userId)) throw new AuthAdminError();
      const { data, error } = await client.auth.admin.mfa.listFactors({ userId });
      if (error) throw new AuthAdminError();
      return data.factors.map((f) => ({ id: f.id, status: f.status }));
    },
    async deleteFactor(userId, factorId) {
      if (!UUID.test(userId) || !UUID.test(factorId)) throw new AuthAdminError();
      const { error } = await client.auth.admin.mfa.deleteFactor({ id: factorId, userId });
      if (error && error.status !== 404) throw new AuthAdminError();
    },
    async listUsers(page, perPage) {
      const { data, error } = await client.auth.admin.listUsers({ page, perPage });
      if (error) throw new AuthAdminError();
      return data.users.map((u) => ({ id: u.id, createdAt: new Date(u.created_at) }));
    },
  };
}
