/** A stored E.164 US/Canada number shown the way people type it: +14155552671 -> (415) 555-2671. Others are left as stored. */
export function formatPhoneForInput(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
