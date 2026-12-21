# sports-mgmt project rules (the constitution)

Rules that hold on every change, whichever lane the work is on. Principles I–XIII and the
constraints are unchanged from v1.0.0; v2.0.0 replaced the workflow section and moved this file
from `.specify/memory/constitution.md`.

## Risky areas

A change that touches any of these goes through the full lane (`/leanflow:feature`): a plan, tests
written first by a separate agent, a security review and the full check. Everything else takes the
fast lane (`/leanflow:quick`).

- **Who can read or change whose data:** row-level security policies, the `authz` functions, roles
  and permissions, guardianship, invites, sign-in and MFA (I, V).
- **Children's personal and sensitive data:** new personal fields, documents, retention, anything
  shown to coaches or volunteers (II, III, XII).
- **Money:** fees, charges, refunds, Stripe (VIII).
- **Messages and consent:** who gets a text, push or email, and opt-outs (VI, VII).
- **Audit and sideline events:** anything that writes or could alter them (IV).
- **Data leaving the system:** a new outside service, outbound call or dependency (IX).
- **Migrations that change or drop existing data.**

## Core Principles

### I. Tenant Isolation

- Every table holding organization data MUST have row-level security enabled, with policies
  that call shared authorization functions. No table is exempt "because only the API writes it".
- Access across organizations (a league seeing member orgs, an opposing org verifying a
  weigh-in) MUST go through an explicit, scoped, expiring grant recorded in the database.
  Implicit access by shared league membership is not enough.
- Writes involving money, eligibility or more than one organization MUST go through the API
  service, which checks the same authorization functions as row-level security.
- *Check:* a persona × table test matrix runs in CI and proves that each role in org A can't
  read or change org B's rows. Every new table is added to the matrix in the feature that adds it.

### II. Data Minimization and the Sensitivity Split

- The product MUST NOT collect Social Security numbers, and collects nothing it doesn't use.
- Every new personal-data field states its purpose in the feature's spec or data model.
- Sensitive data (medical notes, addresses of restricted households, documents, birth dates
  beyond age group, background-check status) MUST live in separate tables. Coaches and
  volunteers can't read those tables unless the spec names the need.
- Personal data MUST NOT appear in logs, error reports or analytics events.
- *Check:* the data model lists purpose and sensitivity for each field, and access tests cover
  the sensitive tables for the coach role.

### III. Two-Tier Documents, Retention Enforced in Code

- Uploaded eligibility documents (birth certificates, report cards, proof of residence) are
  stored only for a set retention window. The durable record is the **verification record**:
  what was checked, by whom, on what date, and the result.
- Deletion MUST be done by scheduled jobs that leave a receipt. Retention periods are settings,
  and a legal hold MUST stop deletion for the records it covers.
- The published privacy and retention policy MUST describe what the code actually does.
- *Check:* tests prove that images past retention are deleted, that held items are not, and that
  the verification record survives deletion of its image.

### IV. Append-Only Audit

- Every change to eligibility, weight, play counts, money, roles and guardianship MUST write an
  audit entry (who, when, what, before and after). Every view of a document is logged.
- Sideline data (play counts, weigh-ins, attendance) is stored as events. A correction is a new
  event that points to the one it corrects; events are never edited or deleted.
- Audit entries can't be changed or deleted by any application role.
- *Check:* tests prove that each covered change writes an entry and that application roles can't
  update or delete audit rows or events.

### V. Guardians: Soft Primary, Equal Access Once Added

- The guardian who registers a child or creates the child's profile becomes the **managing
  guardian**. Adding another guardian (parent, grandparent, step-parent) MUST be a short flow
  from the child's profile, accepted on the invitee's own login.
- Every added guardian has the same access to the child: view and edit the record, receive every
  message, register and pay. No feature may route a guardian's access through another
  guardian's account.
- The managing guardian can add and remove guardians and hand the managing role to another
  guardian. Every add, removal and edit is audited (IV), and the other guardians are notified.
  A removed guardian is told and can ask an org admin to review it. Admins can restore a
  guardian or reassign the managing role.
- Custody restrictions (e.g. can't see an address, can't pick up) MUST be set only by an org
  admin, with the court order on file. The restricted guardian sees that a restriction exists,
  not the hidden details.
- *Check:* tests cover each guardian role's access, removal and restoration, and that each
  restriction hides exactly the fields it names.

### VI. Safe Adult-to-Minor Communication

- In v1, minors have no accounts and no logins. Communication goes to guardians.
- The product MUST NOT offer one-on-one channels between an adult and a minor.
- A way to report a concern MUST ship in the same release as messaging.
- *Check:* the spec for any messaging or account feature states how it meets this principle.

### VII. Consent Is Data

- Consent is recorded per guardian, per channel (SMS, push, email) and per purpose, with a
  timestamp and the version of the wording shown.
- Operational messages and marketing messages are kept apart. Marketing needs its own consent.
- Opt-outs (including SMS STOP) take effect immediately for that channel and purpose.
- *Check:* tests prove that no message goes out on a channel or purpose without a matching
  consent, and that opt-out is honored before the next send.

### VIII. No Card Data, No Custody of Funds

- Card details MUST be entered only into Stripe-hosted or Stripe SDK components; our servers and
  databases never see card numbers.
- The organization is the merchant of record. The platform MUST NOT hold, pool or move families'
  money through its own accounts. Its revenue is application fees or subscriptions.
- Changing either rule requires an ADR plus counsel sign-off (money-transmitter risk).
- *Check:* the security review confirms no card fields or fund-holding flows were added.

### IX. No Child Data to Third Parties

- Children's data MUST NOT go to advertisers, sponsors, analytics providers or AI providers.
- The AI help assistant receives documentation and the user's question with personal details
  removed, and nothing else.
- Each third-party service that receives any personal data is listed in an ADR naming exactly
  what it receives and why. Payment, messaging and hosting providers are listed this way.
- *Check:* the security review confirms that new outbound calls send no child data beyond what
  the provider's ADR allows.

### X. League Rules Are Versioned Settings

- League rules (age and weight limits, minimum play, roster sizes, eligibility requirements) are
  data, not code. Rule sets are layered (national, league, local) and carry effective dates.
- Every game, weigh-in and eligibility decision MUST be judged by the rules in force on its date.
  It is never judged by today's rules.
- *Check:* tests evaluate the same record under two rule versions with different effective dates.

### XI. Accessibility Is a Release Requirement

- Every user-facing screen MUST meet WCAG 2.1 AA. On the native apps that includes Dynamic Type,
  VoiceOver and TalkBack labels, contrast in both light and dark themes, and large tap targets.
- *Check:* a feature that changes the UI isn't done until its screens pass automated
  accessibility checks and a screen-reader pass recorded in the feature's verification.

### XII. Background Checks Stored as Status Only

- The product stores only a background check's status, provider reference and dates, never the
  report itself.
- The background-check provider runs the consent, disclosure and adverse-action steps the Fair
  Credit Reporting Act (FCRA) requires.
- *Check:* the coach-compliance data model holds no report contents.

### XIII. Mobile-First

- Every user-facing capability, admin work included, MUST ship usable on a phone first. The
  browser portal is an extra surface, never the only place a task can be done.
- Exceptions (e.g. very large imports) MUST be named in the feature's spec with the reason.
- Admin flows get a phone design (step-by-step flows, queues, summary cards, share-sheet
  exports), not a shrunken desktop page.
- *Check:* the spec's acceptance scenarios run on a phone-sized screen.

## Additional Constraints

- **Secrets:** API keys, service-role keys and provider credentials MUST come from the
  environment or a secret store. They MUST NOT be committed or shipped in the mobile app bundle,
  and MUST NOT appear in logs or errors. The mobile app holds only public keys.
- **Admin authentication:** org admin and treasurer roles MUST use multi-factor authentication
  that works entirely on a phone, including recovery after a lost phone.
- **Offline sideline work:** features used at fields (rosters, play counts, weigh-ins, emergency
  contacts) MUST keep working without a connection and sync without losing or duplicating events.
- **Law follows the user:** Texas law (including the app-store age-signal rules under SB 2420 and
  the card-surcharge ban) and the TCPA texting-consent rules apply from the first release with
  real families. A feature that touches them cites them in its spec.
- **Outbound requests:** requests to outside services MUST NOT carry users' or founders'
  personal details beyond what the provider's ADR allows (IX).

## Development Workflow

- Work runs on the leanflow workflow. A trivial change is made directly. Any other change starts
  from a one-page brief (`specs/NNN-name/brief.md`) that the owner approves before code is written.
- **Fast lane (the default):** whoever builds the change writes its tests: logic that branches,
  access rules, money and anything that writes data. Tests assert behaviour; they do not pin
  wording, layout or whole lists. The change passes `scripts/verify --quick` and the slower tests
  for what it touched, and gets one review.
- **Full lane (risky areas above):** adds a plan in the brief, tests written first by an agent
  that does not build the feature, a security review, and one full `scripts/verify` run.
- `scripts/verify` is the single definition of passing. Nothing is called done while it is red,
  and a report always says which tier ran.
- Any decision that outlives a feature (stack, hosting, auth and tenancy model, payments,
  messaging, offline sync, a third-party data flow) gets an ADR in `docs/adr/`.
- A full-lane plan states how the change keeps each principle it touches. A violation is listed
  with its reason, or the plan is revised.
- Multi-tenant tests use at least two organizations in their fixtures.
- **Before the first real users,** the checks relaxed for fast building are restored and run in
  full: every phone flow, the accessibility passes (XI) and `scripts/verify --all`.
  `docs/release-blockers.md` tracks them.

## Governance

- These rules come before other project guidance (CLAUDE.md files, agent and skill prompts).
- Changes need the owner's approval. Versioning: MAJOR for removing or redefining a principle or
  the workflow, MINOR for a new principle or materially expanded rule, PATCH for wording.
- Reviews check a change against the *Check* line of each principle it touches. `/leanflow:retro`
  proposes changes here only for a lesson that repeated or caused real damage, within this file's
  word limit (`.leanflow/budgets`).
- Legal questions (COPPA operator status, money transmission, fee pass-through, retention
  periods) are settled by counsel. Where counsel's answer changes a principle, it is amended.

**Version**: 2.0.0 | **Ratified**: 2026-11-28 | **Last Amended**: 2026-12-20
