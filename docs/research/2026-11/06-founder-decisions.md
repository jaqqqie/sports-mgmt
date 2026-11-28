# Founder decisions (round 1)

- Date: 2026-11-28
- Answers the "needed before we start" questions from the build-vs-live triage. Feeds `/speckit-constitution` and the foundation feature's spec.

## 1. Guardians on a child's record

**Decision:** a "soft primary" model.

- The guardian who registers the child (or first creates the profile) becomes its **managing guardian**.
- Adding another guardian (a parent, grandparent, step-parent) is quick: an invite by phone or email from the child's profile, accepted on the invitee's own login.
- Once added, every guardian has **the same access**: view and edit the child's record, get every message, register the child, pay.
- The managing guardian can **add and remove** other guardians.

**Defaults proposed with it (confirm in the foundation spec):**

- Every add, remove and edit is logged, and the other guardians are notified.
- The managing role can be handed to another guardian.
- A removed guardian is told they were removed and can ask an org admin to review. An admin can restore a guardian or reassign the managing role. This covers the managing guardian removing a legal parent in a custody dispute; Texas gives both parents equal access unless a court order says otherwise (02 §2.5).
- Other guardians can't remove each other. Whether they can invite more guardians is left to the spec.

## 2. Custody restrictions

**Decision:** only an org admin sets a restriction (e.g. can't see the address, can't pick up), and only with the court order on file. The restricted guardian sees that a restriction exists, not the hidden details.

## 3. Release order after the foundation

**Decision:** registration first.

1. Foundation: orgs, seasons, people, households/guardians, roles and permissions, phone login.
2. Registration and payments. These are the Chargers' Fall 2027 registration, which opens around May 2027.
3. Rosters and team assignment.
4. Messaging and scheduling.
5. Eligibility documents.
6. Tackle module (play counts, weigh-ins).
7. Coach compliance (certifications, background checks).

## 4. Player portfolio

**Decision:** a history that follows the child across seasons, orgs and sports: teams, positions, divisions, weigh-ins, play counts and verified eligibility. Guardians own it, and it moves with the child when they change orgs.

**Data-model consequence:** the child (person) record sits above any one org, and org-scoped records (registrations, roster spots, weigh-ins) point to it. This doesn't weaken tenant isolation: an org sees only its own records about the child, and guardians see all of them.
