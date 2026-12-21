/** /v1/children* handlers: reads, edits, guardian removal, hand-off and leave. */
import type { ActivityItem, ChildDetail, ChildSummary } from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { fail, noContent, ok, type RouteTable } from "./engine";

/** `can.*` as the service computes it from the role and the invariants (contracts/api.md). */
export function recomputeChild(child: ChildDetail): ChildDetail {
  const managing = child.myRole === "managing";
  const used = child.guardians.length + child.openInvites.length;
  return {
    ...child,
    limits: { ...child.limits, used },
    can: {
      invite: managing && used < child.limits.maxGuardiansAndInvites,
      removeGuardians: managing,
      handOff: managing && child.guardians.length > 1,
      leave: !managing && child.guardians.length > 1,
    },
  };
}

export function replaceChild(world: FakeWorld, next: ChildDetail): ChildDetail {
  const updated = recomputeChild(next);
  world.children = world.children.map((c) => (c.id === updated.id ? updated : c));
  return updated;
}

function addActivity(world: FakeWorld, childId: string, item: Omit<ActivityItem, "id" | "at">) {
  const list = world.activity[childId] ?? [];
  const id = String(2000 + list.length);
  world.activity[childId] = [{ id, at: new Date().toISOString(), ...item }, ...list];
}

const me = (world: FakeWorld) => ({
  kind: "adult" as const,
  name: `${world.me.profile?.firstName ?? "Me"} ${world.me.profile?.lastName ?? ""}`.trim(),
  isMe: true,
});

export function installChildren(t: RouteTable): void {
  t.route("GET", "/v1/children", ({ world }) => {
    const children: ChildSummary[] = world.children
      .map((c, i) => ({
        id: c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        preferredName: c.preferredName,
        myRole: c.myRole,
        colorSlot: i, // the world keeps children in the order they were added
      }))
      .sort(
        (a, b) => a.firstName.localeCompare(b.firstName) || a.lastName.localeCompare(b.lastName),
      );
    return ok({ children });
  });
  t.route("GET", "/v1/children/:childId", ({ world, params }) => {
    const child = world.children.find((c) => c.id === params.childId);
    return child ? ok(child) : fail(404, "not_found");
  });
  t.route("PATCH", "/v1/children/:childId", ({ world, params, body }) => {
    const child = world.children.find((c) => c.id === params.childId);
    if (!child) return fail(404, "not_found");
    const patch = (body ?? {}) as Partial<
      Pick<ChildDetail, "firstName" | "lastName" | "preferredName" | "dateOfBirth">
    >;
    const changes = (Object.keys(patch) as Array<keyof typeof patch>).map((field) =>
      field === "dateOfBirth"
        ? { field, changed: true as const }
        : { field, before: child[field] ?? null, after: patch[field] ?? null },
    );
    addActivity(world, child.id, {
      actor: me(world),
      action: "child.updated",
      changes,
      subject: null,
    });
    return ok(replaceChild(world, { ...child, ...patch }));
  });
  t.route("GET", "/v1/children/:childId/activity", ({ world, params }) => {
    if (!world.children.some((c) => c.id === params.childId)) return fail(404, "not_found");
    return ok({ items: world.activity[params.childId as string] ?? [], nextCursor: null });
  });

  t.route("POST", "/v1/children/:childId/guardians/:guardianshipId/remove", ({ world, params }) => {
    const child = world.children.find((c) => c.id === params.childId);
    if (!child) return fail(404, "not_found");
    if (child.myRole !== "managing") return fail(403, "not_managing");
    const target = child.guardians.find((g) => g.guardianshipId === params.guardianshipId);
    if (!target) return fail(404, "not_found");
    if (target.isMe || target.role === "managing") return fail(409, "not_eligible_target");
    replaceChild(world, {
      ...child,
      guardians: child.guardians.filter((g) => g.guardianshipId !== target.guardianshipId),
    });
    addActivity(world, child.id, {
      actor: me(world),
      action: "guardian.removed",
      changes: [],
      subject: { name: `${target.firstName} ${target.lastName}` },
    });
    return noContent();
  });

  t.route("POST", "/v1/children/:childId/hand-off", ({ world, params, body }) => {
    const child = world.children.find((c) => c.id === params.childId);
    if (!child) return fail(404, "not_found");
    if (child.myRole !== "managing") return fail(403, "not_managing");
    const toId = (body as { toGuardianshipId?: string } | undefined)?.toGuardianshipId;
    const target = child.guardians.find((g) => g.guardianshipId === toId);
    if (!target || target.isMe) return fail(409, "not_eligible_target");
    const next = replaceChild(world, {
      ...child,
      myRole: "guardian",
      guardians: child.guardians.map((g) =>
        g.guardianshipId === toId
          ? { ...g, role: "managing" as const }
          : { ...g, role: "guardian" as const },
      ),
    });
    addActivity(world, child.id, {
      actor: me(world),
      action: "guardian.managing_handed_off",
      changes: [],
      subject: { name: `${target.firstName} ${target.lastName}` },
    });
    return ok(next);
  });

  t.route("POST", "/v1/children/:childId/leave", ({ world, params }) => {
    const child = world.children.find((c) => c.id === params.childId);
    if (!child) return fail(404, "not_found");
    if (child.guardians.length < 2) return fail(409, "last_guardian");
    if (child.myRole === "managing") return fail(409, "must_hand_off_first");
    world.children = world.children.filter((c) => c.id !== child.id);
    return noContent();
  });
}
