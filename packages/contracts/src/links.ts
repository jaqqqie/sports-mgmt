import { REGISTRATION_CODE_RE } from "./api/registrations.js";

export type LinksConfig = {
  /** Universal/App Link host, e.g. `links.example.invalid`. */
  linksHost: string;
  /** Custom scheme without `://`, e.g. `sportsmgmt`. */
  appScheme: string;
  /**
   * Which form we EMIT (the parser accepts both). `scheme` (default, 001): `{appScheme}://...`.
   * `https`: Universal/App Link on `linksHost`, for when the domain is live (plan D1).
   */
  form?: LinksForm;
};

export type LinksForm = "scheme" | "https";

function linkBase(cfg: LinksConfig): string {
  return cfg.form === "https" ? `https://${cfg.linksHost}/` : `${cfg.appScheme}://`;
}

export type InternalRoute =
  | { kind: "invite"; token: string; path: string }
  | { kind: "admin_invite"; token: string; path: string }
  | { kind: "registration"; code: string; path: string }
  | { kind: "magic_link"; tokenHash: string; path: string }
  | { kind: "home"; path: "/" }
  /** 013: back from Stripe's hosted onboarding (research R7). Only the custom-scheme form: the https return page 302s to it. */
  | {
      kind: "stripe_return";
      orgId: string;
      seasonId: string;
      result: "done" | "refresh";
      path: string;
    }
  /** 013: Stripe's 3-D Secure return to the app. Not a navigation (navigation.md §2). */
  | { kind: "payment_redirect"; path: null };

export type UnknownLink = { kind: "unknown" };

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** UNVERIFIED format (spike S1): hex, 40..64 chars. */
export const TOKEN_HASH_RE = /^[0-9a-fA-F]{40,64}$/;

export function buildInviteUrl(token: string, cfg: LinksConfig): string {
  return `${linkBase(cfg)}i#t=${token}`;
}

export function buildAdminInviteUrl(token: string, cfg: LinksConfig): string {
  return `${linkBase(cfg)}a#t=${token}`;
}

export function buildRegistrationUrl(code: string, cfg: LinksConfig): string {
  return `${linkBase(cfg)}r#c=${code}`;
}

/** Href for the email template. `{{ .TokenHash }}` is substituted by Supabase. */
export function buildMagicLinkTemplateHref(cfg: LinksConfig): string {
  return `${linkBase(cfg)}auth/confirm#th={{ .TokenHash }}`;
}

/** Path to give the router for any parse result. Unknown links go home. */
export function toInternalPath(route: InternalRoute | UnknownLink): string {
  return route.kind === "unknown" || route.path === null ? "/" : route.path;
}

function splitUrl(url: string): { head: string; query: string; fragment: string } {
  let rest = url;
  let fragment = "";
  let query = "";
  const h = rest.indexOf("#");
  if (h >= 0) {
    fragment = rest.slice(h + 1);
    rest = rest.slice(0, h);
  }
  const q = rest.indexOf("?");
  if (q >= 0) {
    query = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }
  return { head: rest, query, fragment };
}

/** First value of `key`, looking in the fragment first, then the query (links.md parsing rules). */
function readParam(fragment: string, query: string, key: string): string | null {
  for (const source of [fragment, query]) {
    if (source === "") continue;
    for (const pair of source.split("&")) {
      const eq = pair.indexOf("=");
      if (eq > 0 && pair.slice(0, eq) === key) return pair.slice(eq + 1);
    }
  }
  return null;
}

/**
 * Parse an incoming URL into an internal route. Never throws.
 * - Right host or scheme, `/i` with a valid token: invite.
 * - Right host or scheme, `/a` with a valid token: admin invite (002).
 * - Right host or scheme, `/r` with a valid registration code: registration (009).
 * - Right host or scheme, `/auth/confirm` with a valid token hash: magic link.
 * - Right host (universal link) with any other path: home.
 * - Anything else (wrong host, wrong scheme, bad or missing token): unknown.
 */
export function parseIncomingUrl(url: string, cfg: LinksConfig): InternalRoute | UnknownLink {
  try {
    if (typeof url !== "string") return { kind: "unknown" };
    const trimmed = url.trim();
    const { head, query, fragment } = splitUrl(trimmed);
    const scheme = cfg.appScheme.toLowerCase();
    const host = cfg.linksHost.toLowerCase();

    let path: string;
    let onHost: boolean;
    const lower = head.toLowerCase();
    if (lower.startsWith("https://")) {
      const afterScheme = head.slice("https://".length);
      const slash = afterScheme.indexOf("/");
      const authority = (slash >= 0 ? afterScheme.slice(0, slash) : afterScheme).toLowerCase();
      if (authority !== host) return { kind: "unknown" };
      path = slash >= 0 ? afterScheme.slice(slash) : "/";
      onHost = true;
    } else if (lower.startsWith(`${scheme}://`)) {
      path = `/${head.slice(scheme.length + 3)}`;
      onHost = false;
    } else {
      return { kind: "unknown" };
    }

    const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path;

    if (normalized === "/i") {
      const token = readParam(fragment, query, "t");
      if (token !== null && INVITE_TOKEN_RE.test(token)) {
        return { kind: "invite", token, path: `/invite/accept?t=${token}` };
      }
      return { kind: "unknown" };
    }
    if (normalized === "/a") {
      const token = readParam(fragment, query, "t");
      if (token !== null && INVITE_TOKEN_RE.test(token)) {
        return { kind: "admin_invite", token, path: `/admin-invite/accept?t=${token}` };
      }
      return { kind: "unknown" };
    }
    if (normalized === "/r") {
      const code = readParam(fragment, query, "c");
      if (code !== null && REGISTRATION_CODE_RE.test(code)) {
        return { kind: "registration", code, path: `/kids/sign-up?c=${code}` };
      }
      return { kind: "unknown" };
    }
    if (normalized === "/auth/confirm") {
      const tokenHash = readParam(fragment, query, "th");
      if (tokenHash !== null && TOKEN_HASH_RE.test(tokenHash)) {
        return { kind: "magic_link", tokenHash, path: `/auth/confirm?th=${tokenHash}` };
      }
      return { kind: "unknown" };
    }
    if (!onHost && normalized === "/stripe-return") {
      const orgId = readParam(fragment, query, "o");
      const seasonId = readParam(fragment, query, "s");
      const r = readParam(fragment, query, "r") ?? "done";
      if (
        orgId !== null &&
        seasonId !== null &&
        UUID_RE.test(orgId) &&
        UUID_RE.test(seasonId) &&
        (r === "done" || r === "refresh")
      ) {
        return {
          kind: "stripe_return",
          orgId,
          seasonId,
          result: r,
          path: `/admin/${orgId}/seasons/${seasonId}?focus=fees`,
        };
      }
      return { kind: "unknown" };
    }
    if (!onHost && normalized === "/stripe-redirect")
      return { kind: "payment_redirect", path: null };
    return onHost ? { kind: "home", path: "/" } : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}
