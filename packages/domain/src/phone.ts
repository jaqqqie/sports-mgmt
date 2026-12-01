import { type CountryCode, parsePhoneNumberFromString } from "libphonenumber-js";

export const DEFAULT_PHONE_REGION: CountryCode = "US";

export type PhoneResult = { ok: true; e164: string } | { ok: false };

/** Matches the API's `PhoneE164` schema. */
export const E164_RE = /^\+[1-9]\d{7,14}$/;

/** Normalise user input to E.164. Numbers without a `+` are read in `region` (default US). */
export function normalizePhone(
  input: string,
  region: CountryCode = DEFAULT_PHONE_REGION,
): PhoneResult {
  const parsed = parsePhoneNumberFromString(input.trim(), region);
  if (!parsed?.isValid()) return { ok: false };
  const e164 = parsed.number;
  return E164_RE.test(e164) ? { ok: true, e164 } : { ok: false };
}
