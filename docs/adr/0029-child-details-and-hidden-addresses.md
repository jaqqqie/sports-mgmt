# 0029. A child's details, what a club sees, and hiding an address

- Status: Accepted (2026-12-22, 047 plan gate; takes effect when 047 merges)
- Date: 2026-12-22
- Feature: specs/047-sign-up-questions
- Extends: [0016](0016-registration-links-and-sharing-child-data.md), [0002](0002-tenancy-and-authorization-model.md); related: [0009](0009-consent-records.md), [0015](0015-roles-and-permissions-as-data.md)

## Context

- Sign-ups now collect a home address, emergency contacts, a health note, doctor, insurance and school. Earlier families were told nothing else on the profile is shared.
- Two guardians of one child may live apart, and rule V lets only an org admin, with the court order on file, hide an address from one of them.
- Audit rows can never be deleted, and an active sign-up never ends by itself.

## Decision

- **Kept once, on the child**, one table per kind, never copied to a club. Season answers (sizes, weight, choices) stay on the sign-up.
- **A sign-up records the items it shared.** A club reads only those, through definer functions, while the sign-up is active and until 30 days after the season's end date. Sign-ups under wording versions 1 and 2 share nothing new.
- **Sensitive items open on request**, and each opening is audited. Audit rows name the item, never its content.
- **A hidden address is a row for one adult and one child**, set by a club's admin with the order's date. One function decides it for every read and write. It covers siblings with another guardian in common, outlives the sign-up and the guardianship, applies to that adult in any role, and only the club that set it can lift it. It may name the school too.
- **A hidden guardian can't invite guardians to the child.** This is the one exception to rule V's equal access: an invited second account would undo the hiding.
- An admin who is or was the child's guardian can't set or lift one.

## Alternatives considered

- **Let a parent hide their own address**: rule V reserves it for an admin. A parent can leave the address out and say why to the club; no other guardian is shown that.
- **Copy details to each club**: goes stale and multiplies the most sensitive data.
- **A general custody model** (pick-up, contact limits): nothing needs it yet.

## Consequences

- Every new read of an address or school must go through the hiding function, and gets a test with a hidden guardian.
- An address seen before it was hidden can't be unseen, and a cooperating relative can still pass it on.
- A sign-up shares an address only while the guardian who made it may see it: otherwise a hidden guardian could sign the child up at a friend's club.
- Accepted: a hidden guardian who is an org admin could invite a second account of their own as admin. Invites and openings are in the club's activity.
- Accepted: a guardian who sees a sign-up with details but no address can guess it was left out.
- A club with one admin who is also the child's guardian needs a second admin to hide an address.
- Counsel's answers (the brief lists the questions) may change the 30 days, the proof needed and the invite rule.
