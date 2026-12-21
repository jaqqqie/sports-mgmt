/** /v1/invites* handlers plus invite creation under a child. Tokens are unique, 43 chars, fake. */
import type { ChildDetail, CreateInviteRequest } from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { replaceChild } from "./children";
import { created, fail, noContent, ok, type RouteTable } from "./engine";

/** The child a `valid` accept answers when the world has none (025). */
const NO_CHILD = "c1000000-0000-4000-8000-000000000001";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function findInvite(world: FakeWorld, inviteId: string | undefined) {
  for (const child of world.children) {
    const invite = child.openInvites.find((i) => i.inviteId === inviteId);
    if (invite) return { child, invite };
  }
  return null;
}

export function installInvites(t: RouteTable): void {
  let counter = 0;
  const mint = () => {
    counter += 1;
    return `https://links.example.invalid/i#t=${`fakeToken${counter}`.padEnd(43, "x")}`;
  };
  const message = (world: FakeWorld, url: string) =>
    `${world.me.profile?.firstName ?? "Someone"} invited you to be a guardian on Sports Mgmt. Open this link on your phone: ${url}`;

  t.route("POST", "/v1/children/:childId/invites", ({ world, params, body }) => {
    const child = world.children.find((c) => c.id === params.childId);
    if (!child) return fail(404, "not_found");
    if (child.myRole !== "managing") return fail(403, "not_managing");
    if (child.guardians.length + child.openInvites.length >= child.limits.maxGuardiansAndInvites) {
      return fail(409, "guardian_limit");
    }
    const req = body as CreateInviteRequest;
    const invite = {
      inviteId: `e${String(counter + 1).padStart(7, "0")}-0000-4000-8000-0000000000aa`,
      inviteeName: req.inviteeName,
      relationship: req.relationship,
      status: "pending" as const,
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
    };
    const url = mint();
    replaceChild(world, { ...child, openInvites: [...child.openInvites, invite] } as ChildDetail);
    return created({ invite, inviteUrl: url, shareMessage: message(world, url) });
  });

  t.route("POST", "/v1/invites/:inviteId/reshare", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    if (!found) return fail(410, "invite_invalid");
    if (found.invite.status !== "pending") return fail(410, "invite_invalid");
    if (found.child.myRole !== "managing") return fail(403, "not_managing");
    const url = mint();
    return ok({
      inviteUrl: url,
      shareMessage: message(world, url),
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
    });
  });

  t.route("POST", "/v1/invites/:inviteId/revoke", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    if (!found) return fail(410, "invite_invalid");
    if (found.invite.status !== "pending") return fail(410, "invite_invalid");
    replaceChild(world, {
      ...found.child,
      openInvites: found.child.openInvites.filter((i) => i.inviteId !== params.inviteId),
    });
    return noContent();
  });

  t.route("POST", "/v1/invites/lookup", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    return ok(world.lookups[token] ?? { state: "invalid" });
  });

  t.route("POST", "/v1/invites/accept", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    const state = world.lookups[token]?.state ?? "invalid";
    if (state === "valid") {
      return ok({
        state: "guardian",
        childId: world.acceptChildId ?? world.children[0]?.id ?? NO_CHILD,
      });
    }
    if (state === "already_guardian") return ok({ state: "already_guardian" });
    if (state === "own_invite") return fail(409, "cannot_accept_own_invite");
    if (state === "wrong_address") return fail(403, "invite_wrong_address");
    if (state === "no_email") return fail(410, "invite_no_email");
    return fail(410, "invite_invalid");
  });

  t.route("POST", "/v1/invites/decline", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    const state = world.lookups[token]?.state;
    if (state === "wrong_address") return fail(403, "invite_wrong_address");
    if (state === "no_email") return fail(410, "invite_no_email");
    return state === "valid" ? noContent() : fail(410, "invite_invalid");
  });
}
