# Feature Specification: Accepting an invite takes effect at once

**Feature Branch**: `025-invite-accept-no-approval`

**Created**: 2026-12-19

**Status**: Approved by the owner 2026-12-20 (email rule confirmed: "invite tied to a contact"; one PR)

**Input**: Roadmap item 6b. Owner, 2026-12-19, after TestFlight on staging: "no more approval steps", for every kind of invite.

## How invites work today (read from the code, 2026-12-19)

- **Guardian invites** and **invites an org admin sends** (co-admin, office staff, coach and other team roles) take two steps. The invited person accepts; then the managing guardian, or an org admin, opens a second screen and confirms or rejects. Until then the person has no access, and the acceptance lapses after 7 days.
- **Invites the app's operator sends** (an org's first admin, a league admin) already take effect on accept.
- **Nothing checks who accepts.** An invite is a link the inviter sends from the phone's share sheet. Whoever opens the link while signed in can accept it. The email or phone number the inviter typed is only shown later to the person confirming, who compares it by eye. That look is the only thing that stops a forwarded or mis-sent link from giving a stranger access to a child.

So the approval step cannot simply be deleted: its job has to move somewhere. This spec moves it to the moment of accepting.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An invited guardian accepts and is in (Priority: P1)

A managing guardian invites the child's grandmother by typing her email address and sending her the link. The grandmother opens the link, signs in with that address, reads who invited her and for which child, and taps Accept. She is a guardian straight away: the child is on her Home, and the managing guardian gets a notice that she joined.

**Why this priority**: it is the invite every family uses, and the one the co-developer tripped over in TestFlight.

**Independent Test**: invite a new address to a child, accept as that address, and see the child's record without anyone else doing anything.

**Acceptance Scenarios**:

1. **Given** a pending guardian invite for `gran@example.com`, **When** a person signed in as `gran@example.com` accepts it, **Then** they are a guardian of the child at once, with the same access as any added guardian, and the accept screen takes them to the child.
2. **Given** the same invite, **When** a person signed in with any other address opens the link, **Then** they cannot accept; the screen says the invite is for a different address, shows that address partly hidden (`g•••@example.com`), and tells them to sign in with it or ask for a new invite. It shows nothing about the child.
3. **Given** an accepted invite, **Then** the managing guardian and the other guardians each get a notice naming who joined, and the child's activity shows it. No one is asked to confirm anything.
4. **Given** the wrong person was invited (the inviter typed the wrong address), **When** the managing guardian removes them, **Then** removal works as it does today for any guardian.
5. **Given** an address written with different capital letters or spaces around it, **When** it otherwise equals the invited address, **Then** it counts as the same address.
6. **Given** an accepted invite for a child who may already have a record under the new guardian, **Then** the "possible duplicate child" notice is sent at accept, where it was sent at confirm before.

---

### User Story 2 - An invited admin, office staff member or coach accepts and is in (Priority: P2)

An org admin invites a coach by email for a team. The coach opens the link, signs in with that address and accepts. They are on the team's staff straight away, and the org's admins get a notice that they joined. The same holds for a co-admin and for office roles.

**Why this priority**: same rule, second audience; it reuses everything story 1 settles.

**Independent Test**: invite a new address as a coach, accept as that address, and see the team without an admin doing anything.

**Acceptance Scenarios**:

1. **Given** a pending invite from an org admin for a co-admin, an office role or a team role, **When** the invited address accepts, **Then** they hold that role at once and land where a person with that role lands today after being confirmed.
2. **Given** such an invite, **When** another address opens it, **Then** the outcome is as in story 1, scenario 2, and nothing about the org beyond its name is shown.
3. **Given** a head-coach invite whose head spot was filled after the invite was sent, **When** it is accepted, **Then** the person joins as an assistant coach, and they and the admins are told so.
4. **Given** a team-role invite whose team or season was archived after the invite was sent, **When** it is accepted, **Then** the person joins the organization with no team, as happens today at confirmation.
5. **Given** an invite for a role that has since been retired, **When** it is opened, **Then** it cannot be accepted, as today.
6. **Given** an accepted invite, **Then** the org's admins get one notice naming who joined and as what; the person gets the same "you're in" notice they get today after confirmation.
7. **Given** an operator's invite (first admin, league admin), **Then** it works as today; whether it also checks the address is decided in the plan and listed here if it changes.

---

### Edge Cases

- **Invites sent to a phone number.** People sign in with an email address only, so a phone number cannot be checked. Invite forms ask for an email address only. A pending invite made earlier for a phone number can no longer be accepted; opening it says to ask for a new invite.
- **Acceptances still waiting when this ships.** They were accepted without the address check, so they are closed, not approved. The person and the inviter are told to send a new invite. (Staging only today; there are no real users.)
- **The person is not signed in when they open the link.** They sign in first, as today, then see the invite.
- **The person has two addresses.** They must sign in with the invited one, or the inviter sends a new invite to the address they use. The app never merges accounts.
- **The limits** (8 guardians per child, 10 admins, 100 staff, 6 per team role) count a pending invite as today and are checked at accept.
- **Accepting your own invite**, or an invite for a role you already hold, is refused or closed as today.
- **Old notices and activity lines** about waiting, confirming and rejecting stay readable in history; they no longer lead to a confirm screen.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Accepting a guardian invite MUST make the accepter a guardian of the child in the same step.
- **FR-002**: Accepting an org invite sent by an admin MUST give the accepter the invited role (and team place, where there is one) in the same step.
- **FR-003**: An invite MUST be acceptable only by a person signed in with the email address the invite was made for, compared without regard to capital letters or surrounding spaces. This check MUST be enforced where the invite is accepted on the server side, not only on the screen.
- **FR-004**: A person signed in with a different address MUST be told the invite is for another address, shown only a partly hidden form of it, and shown nothing about the child. The attempt MUST NOT use up or close the invite.
- **FR-005**: Every invite form MUST ask for an email address. A phone number is no longer offered.
- **FR-006**: A pending invite with no email address on it MUST be refused at accept with a message to ask for a new invite.
- **FR-007**: The confirm and reject screens, the "waiting for confirmation" states, the Home "Needs you" row and the Manage "To do" row for confirming an acceptance MUST be removed. No screen may tell a person that someone still has to approve them.
- **FR-008**: At accept, the inviter's side MUST be notified who joined (name, and role or child): the other guardians for a guardian invite, the org's admins for an org invite. The accepter MUST get the notice they get today on confirmation.
- **FR-009**: Each acceptance MUST write an audit entry recording who accepted, which invite, and what access it granted (constitution IV).
- **FR-010**: What used to be decided at confirmation MUST be decided at accept without asking anyone: a filled head spot gives an assistant place; an archived team gives an org place with no team; a retired role refuses.
- **FR-011**: Acceptances waiting for confirmation when the change ships MUST be closed, with a notice to the accepter and the inviter's side.
- **FR-012**: Removing a guardian, an admin or a staff member MUST keep working as today; it is the way to undo a mistaken invite.
- **FR-013**: The wording on invite forms, share messages, accept screens and notices MUST no longer mention a confirmation step, and the invite form MUST say that only that address can accept.

### Key Entities

- **Invite**: who it is for (now always an email address), what it grants, its state. The states "waiting for confirmation" and "rejected" are no longer entered; old rows keep them.
- **Guardianship / membership / team place**: created at accept, pointing back to the invite.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From tapping Accept, the new guardian or staff member reaches the child or the team with no action by anyone else, in every invite kind.
- **SC-002**: In tests, an invite opened by any address other than the invited one grants nothing, for every invite kind, and reveals no child detail.
- **SC-003**: No screen, notice or message written after this change contains "confirm", "waiting" or "approve" about an invite.
- **SC-004**: Every acceptance in tests leaves exactly one audit entry and the notices in FR-008.

## Decisions this replaces

Named once here; each is amended in its own file as part of this feature.

| Where | What it says | Now |
|---|---|---|
| 001 family profiles, FR-018 (and US2-3, US2-4, the 7-day acceptance expiry, SC-002) | Accepting grants nothing; the managing guardian confirms after seeing the name and sign-in email | Accepting grants access; the address is checked by the app |
| 002 org admin, FR-016, FR-012 (and US2-2) | A co-admin acceptance is confirmed by an admin with a second sign-in step | Accept grants the role |
| 006 staff roles, FR-013, FR-014 | Confirmation is 002's; head-spot and archived-team choices are made at confirm | Decided at accept (FR-010) |
| 007 office staff, FR-006, FR-016 | Acceptance and confirmation unchanged | Accept grants the role |
| 016 Needs you, FR-002, FR-007; 020 Manage, AS-3 | Rows that ask someone to confirm an acceptance | Rows removed |
| 001 and 002: an invite is for an email or a phone number | | Email only |
| Release blocker 31b | Admin acceptances are missing from Needs you | No longer applies |

The constitution does not require a confirmation step. Principle V asks that an added guardian accept "on the invitee's own login", which this keeps and makes stricter. No constitution change is needed.

## Assumptions

- People sign in with an email address only, and a signed-in address has been proven by a code sent to it. That is what makes FR-003 a real check.
- The inviter knows, or can ask for, the invited person's email address.
- There are no real users yet, so closing waiting acceptances and phone-number invites costs nothing beyond staging test data.
- Admins still need their second sign-in step to send an invite until slice 6c removes it; this slice does not change that.

## Out of Scope / Follow-ups

- Removing the admins' second sign-in step (6c).
- Any new look for these screens (roadmap item 7). Screens lose their waiting states and confirm pages; nothing else is redesigned.
- Sending the invite email from the app. The inviter still sends the link from the share sheet.
- Signing in with a phone number.
- Phone flows are not run in this slice (simulators are paused). The flows that walk accept then confirm are listed in the tasks and in the release list for one repair pass later.

## Settled at the plan gate (approved 2026-12-20)

These go beyond the spec text above and were shown to the owner with the plan.

| What | Detail |
|---|---|
| US2-AS7 answered | Operator invites (first admin, league admin) are email-only and address-checked like the rest. The operator tool no longer takes a phone number. |
| Stricter than US2-AS2 | A wrong address sees nothing about the org either, not even its name. |
| Decline is checked | Only the invited address can decline, so a forwarded link cannot close an invite. |
| New button | The wrong-address view offers "Sign out and use another email". |
| Depends on 024 | The address check is only safe while "Confirm email" is on (measured 2026-12-20; see plan.md). |

## Changed after approval

Each can still be undone until the branch is merged.

| Date | What changed | Why |
|---|---|---|
| 2026-12-20 | A new database rule (migration 81) throws away any password set on an account before its email address was proven, at the moment it is proven. Not in the approved plan. | Review found that a stranger could sign up with a password for someone else's address; if the owner then used the unrequested email's code or button, the stranger's password still worked. That is an account takeover and would defeat the email rule. The app never uses passwords. |
| 2026-12-20 | After Accept, a staff member with no team and nothing to manage lands on Home, not Manage. | The plan sent them to a Manage tab they cannot see; they were bounced to Home after a flash. |
| 2026-12-20 | Accepting a team invite locks the team before the organization. | The planned order could deadlock with an admin inviting for the same team at the same moment. |
| 2026-12-20 | The tests and the hosted settings check now fail if any other sign-in method (another provider, phone, anonymous, account linking) is on. | The email rule is only safe while a signed-in address was proven by a code. |
| 2026-12-20 | The Manage row reads "N staff invites not answered yet" (was "waiting for an answer"). | SC-003 bans "waiting" about invites. |
| 2026-12-20 | The closure of waiting org acceptances is recorded as done by the operator, with a note in the audit entry that the system did it. | The org audit has no "system" actor; adding one needed a schema and wording change. |
| 2026-12-20 | The inviter's own Decline is refused (they revoke instead); a retired role with a wrong address answers "wrong address" on accept. | Followed the contract's check order; neither can be reached from the app's screens. |

