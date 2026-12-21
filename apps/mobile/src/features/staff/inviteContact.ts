import type { InviteContact } from "@sm/contracts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The contact to send, or the message for the field. Invites go to an email address only (025). */
export function parseContact(
  raw: string,
): { ok: true; contact: InviteContact } | { ok: false; message: string } {
  const value = raw.trim();
  return EMAIL.test(value)
    ? { ok: true, contact: { kind: "email", value } }
    : { ok: false, message: "Enter a valid email address." };
}
