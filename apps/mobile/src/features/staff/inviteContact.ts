import type { AdminInviteCreateRequest } from "@sm/contracts";
import { normalizePhone } from "@sm/domain";

export type ContactKind = "email" | "phone";

/** 002's two contact choices on every invite form. */
export const CONTACT_KIND_CHOICES = [
  { value: "email", label: "Email", testID: "admin-invite-kind-email" },
  { value: "phone", label: "Phone number", testID: "admin-invite-kind-phone" },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The contact to send, or the message for the field (002's wording). */
export function parseContact(
  kind: ContactKind,
  raw: string,
): { ok: true; contact: AdminInviteCreateRequest["contact"] } | { ok: false; message: string } {
  const value = raw.trim();
  if (kind === "email") {
    return EMAIL.test(value)
      ? { ok: true, contact: { kind: "email", value } }
      : { ok: false, message: "Enter a valid email address." };
  }
  const phone = normalizePhone(value);
  return phone.ok
    ? { ok: true, contact: { kind: "phone", value: phone.e164 } }
    : { ok: false, message: "Enter a valid phone number." };
}
