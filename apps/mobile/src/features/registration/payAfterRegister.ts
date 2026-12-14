/**
 * 013: Register pushes the pay step over the child's page, which makes the page blur. The blur ends the after-Register line (009: it is
 * for this visit only), except for that one push: the form marks it here just before pushing the pay step, and the page's blur takes
 * the mark and keeps the line, so Pay later / Back returns to it, focused. Any other blur (another page opened from the child's page)
 * finds no mark and clears the line.
 */
let pending: string | null = null;

/** The form is about to push the pay step for this registration. */
export function markPayAfterRegister(registrationId: string): void {
  pending = registrationId;
}

/** The child's page blurred while showing the line for this registration: true once, if the blur is the push to the pay step. */
export function takePayAfterRegister(registrationId: string): boolean {
  const mine = pending === registrationId;
  pending = null;
  return mine;
}

/** For tests: is a mark waiting? */
export function payAfterRegisterPending(registrationId: string): boolean {
  return pending === registrationId;
}
