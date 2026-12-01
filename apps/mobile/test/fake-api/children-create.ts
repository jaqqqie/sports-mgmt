/** POST /v1/children (US1-5, US1-6): the caller becomes the managing guardian. Reads live in children.ts. */
import type { ChildDetail } from "@sm/contracts";
import { utcDateOf, validateDateOfBirth } from "@sm/domain";
import { randomUUID } from "expo-crypto";
import { created, fail, type RouteTable } from "./engine";

const isName = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length >= 1 && v.trim().length <= 100;

export function installChildrenCreate(t: RouteTable): void {
  t.route("POST", "/v1/children", ({ world, body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    if (!isName(b.firstName)) fields.firstName = "invalid";
    if (!isName(b.lastName)) fields.lastName = "invalid";
    if (typeof b.dateOfBirth !== "string") fields.dateOfBirth = "invalid";
    if (Object.keys(fields).length > 0) return fail(422, "validation_failed", fields);

    const dob = validateDateOfBirth(b.dateOfBirth as string, utcDateOf(new Date()));
    if (!dob.ok) {
      if (dob.reason === "format")
        return fail(422, "validation_failed", { dateOfBirth: "invalid" });
      return fail(422, "invalid_dob", { dateOfBirth: dob.reason });
    }

    const me = world.me.profile;
    const id = randomUUID();
    const preferred =
      typeof b.preferredName === "string" && b.preferredName.trim() ? b.preferredName.trim() : null;
    const child: ChildDetail = {
      id,
      firstName: (b.firstName as string).trim(),
      lastName: (b.lastName as string).trim(),
      preferredName: preferred,
      dateOfBirth: b.dateOfBirth as string,
      myRole: "managing",
      guardians: [
        {
          guardianshipId: randomUUID(),
          adultId: world.me.authUserId,
          firstName: me?.firstName ?? "",
          lastName: me?.lastName ?? "",
          relationship:
            (b.myRelationship as ChildDetail["guardians"][number]["relationship"]) ?? null,
          role: "managing",
          isMe: true,
        },
      ],
      openInvites: [],
      limits: { maxGuardiansAndInvites: 8, used: 1 },
      can: { invite: true, removeGuardians: true, handOff: false, leave: false },
    };
    world.children = [...world.children, child];
    return created({ child });
  });
}
