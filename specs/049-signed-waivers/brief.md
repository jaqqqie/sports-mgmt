# 049 — Signed waivers (registration slice 10c)

**Lane:** full: it decides who can read signed papers about children, stores the app's first files, and its records can't be repaired later.

## What and why

A club adds its waiver PDFs to a season. Parents open and sign each one during sign-up. The club can later show who signed, when, and exactly which PDF. Items 34–37, 39 and the signature part of 40.

## Done when

- A1. **Admin, "Waivers" on a season** (mockup A4, top half): add, look at, replace or remove a PDF for concussion, liability, code of conduct, photo release, equipment return (with its dollar amount) and volunteer duties. A copied season keeps them.
- A2. **Parent, new step 4 of 5, "Read and sign"** (P6): each PDF must be opened before its Sign button works; the parent types their full name for each. The photo release can be answered no. A season without waivers skips the step.
- A3. An admin switches the child's signature on or off for each waiver. Where it is on, the child also types their name, or the parent says the child is too young. Where it is off, the child is never asked.
- A4. A child can't be signed up with a waiver missing, unopened, or replaced meanwhile. The parent is sent back to what changed; the rest stays signed.
- A5. Any guardian, and the club's admins, can open a signed record: typed name, times, and the PDF itself, which can be saved or shared.
- A6. An admin sees who signed and who didn't, and each "no" to photos. This stays after a sign-up or season ends.
- A7. Nobody can change or delete a signature or a PDF that was used. Coaches, registrars, treasurers, league admins and other clubs see no signatures.

## Out of scope

- Children's documents and photos (10f). Charging for equipment (10e or later).
- Signing after sign-up. Families who signed up earlier show "Not signed"; the club uses paper for them.
- Waiver text written by us. Signing for a parent who wants paper.

## Legal assumptions (sources in ADR 0031; the lawyer reviews before go-live)

| Question | We assume | How sure | If the lawyer disagrees |
|---|---|---|---|
| 1. Typed name | Valid. We record the account and its email, the typed name, the exact PDF, when it was opened and signed, and the words above the button | High | Change those words or add a drawn signature: one screen |
| 2. Signing away a child's claims | Probably not possible in Texas; less clear for non-profits. The app never says a waiver protects the club, and tells admins to ask a lawyer or insurer | High; medium for non-profits | Words on two screens |
| 3. Child signs on the parent's phone | Doesn't bind the child; shows the risks were explained. K&K Insurance's sample form has it | High; medium on its value | Flip or remove one switch |
| 4. Open, then sign | Close to what is expected, if each paper has its own full typed name and is signed every season. The best source is a broker from 2014, so each club should ask its insurer | Medium | Add a tick, initials or "reach the last page": one screen |
| 5. How long to keep | Until the child turns 24 | Medium | One number; nothing is due for six years |

In every case, signatures already given stay as they were; families would sign again.

## Questions, answered

Approved by the owner with all three recommendations (2026-12-23).

1. **Child signs the liability waiver too:** yes. Each club can switch the child's signature on or off, for each waiver. It starts on for concussion and liability, off for the rest.
2. **No liability waiver added yet:** the club can still open registration, with a clear warning.
3. **Signatures after the usual 30 days:** the club keeps seeing them, signatures only.

## Plan

**Approach.** The PDFs live in our Postgres database, so a file, its signature and the backup can't drift apart. Signatures are sent with the sign-up and saved together with it: both or neither. Not built: a file store, an e-signature service, a stamped PDF per family.

**Where the PDFs are and who can open them.** Up to 5 MB, PDF only. No public link: every opening goes through the API with a sign-in. A waiver in use: the club's admins, and any signed-in person with that season's open sign-up link. A signed one: that child's guardians and the club's admins.

**Proving the version.** A changed PDF is a new row; old ones can't be edited. The signature stores the file and its fingerprint (SHA-256), and the audit log, which nobody can edit, stores the fingerprint again. Opening a record recomputes it and shows a warning instead of the PDF if they differ.

**Data** (migrations 93 tables, 94 commands)
- `app.waiver_kind`: `concussion, liability, conduct, photo, equipment, volunteer`.
- `app.waiver_file(id, organization_id, name, bytes, byte_size, sha256, uploaded_by_adult_id, uploaded_at)`: append-only.
- `app.season_waiver(season_id, kind, organization_id, file_id, child_signs, amount_cents, version, updated_by_adult_id, updated_at)`, key `(season_id, kind)`.
- `app.waiver_opening(id, adult_id, season_id, file_id, opened_at)`: append-only.
- `app.waiver_signature(id, registration_id, organization_id, child_id, adult_id, kind, file_id, sha256, answer 'signed'|'declined', typed_name, child_typed_name, child_too_young, amount_cents, child_name, signer_name, signer_email, wording_version, opened_at, signed_at)`: append-only, one per sign-up and kind. Only `photo` may be `declined`.
- Commands: `set_season_waiver`, `remove_season_waiver`, `open_waiver`, `register_child` (adds `p_signatures`), `waiver_record`, `season_signatures`.
- Changing waivers needs `registrations.manage`; reading signatures needs `registration_details.read`. No new permission.

**API**
- `GET /admin/orgs/:orgId/seasons/:seasonId/waivers`; `PUT` and `DELETE …/waivers/:kind`; `GET …/waivers/:kind/file`; `GET …/waivers/signatures`
- `POST /registration-links/waiver {code, fileId}`: records the opening, returns the PDF
- `POST /registrations` adds `signatures [{kind, fileId, amountCents, answer, typedName, childTypedName, childTooYoung}]`. Anything changed: 409 with `waivers`.
- `GET /children/:childId/registrations/:registrationId/waivers`, and `…/waivers/:kind/file`; the same two for admins

**Phone.** Picking a file, showing it and sharing it use modules the app already has, so no new dependency. **Unmeasured:** a PDF inside the app's web view on a real iPhone; I can't run one here. Android's web view can't show PDFs, so there it opens through the share sheet.

**Rules kept**
- **I:** row-level security on all four tables with no direct reads; functions check the club or the guardianship. All join the persona matrix.
- **II:** new personal data is the typed names and the email at signing, kept to prove who signed. No IP address. Other guardians see the signer's name, not the email. No names in logs.
- **III:** these are agreements, not eligibility documents, so they aren't deleted early. The deletion job, with legal hold, becomes a release-blocker row with its date.
- **IV:** adding, replacing, removing, signing, and each opening of a signed record are audited.
- **V:** one guardian's signature is enough; every guardian can see it.
- **VI, IX, XIII:** no account for the child, nothing leaves our system, all on the phone.

**Accepted.** Old app versions can't sign up for a season that has waivers. We prove the PDF was sent to the parent, not that they read it.

**Tests first** (two clubs, two families, two guardians): A2–A7; signing without opening, with someone else's opening, or with another club's file; a PDF or amount replaced mid-form; a repeated send; a failure halfway leaving neither sign-up nor signature; update and delete refused; reads by every other role; access after withdrawal and season end; a removed guardian; a file that is too big or not a PDF.

**Keys needed from you:** none.

---

## Work log

- [x] Legal research, ADR 0031 (proposed), lawyer's list, roadmap
- [x] Spike: PDFs in Postgres (5 MB: write 79 ms, read 54 ms, same bytes; local container)
- [x] Owner's yes on the brief, all three recommendations (2026-12-23)
- [x] Exact interfaces, below
- [x] Tests first (separate agent)
- [x] Database, API, contracts
- [x] Phone: parent step and records; admin Waivers and signatures
- [x] Demo data
- [x] `/code-review` and security review, one fix round
- [x] Full check without phone flows; blocker rows

### Changed after approval

- `waiver_signature.organization_id` has no key of its own to the club (it holds through `file_id`): with one, a sign-up and an admin's change could deadlock. Found by the race test.
- Audit `registration.waiver_opened` adds `byClub: true` when the club opened it, so the family's activity names the club, never the admin, as for private details.
- The guard "no table stores a sign-in email" (056) now allows one column, `waiver_signature.signer_email`, as approved in the Plan.
- `app.my_ended_signed_sign_ups(p_child)` and `endedSigned` on `GET /children/:childId/registrations`: the child page lists active sign-ups only, so a family could not reach what it signed for an ended one (A5).

### Deferred

## Interfaces (the tests and the build both follow these exactly)

SQL functions are `security definer`, `search_path = ''`, execute for `authenticated` only. Refusals as today: SM001 not found or not allowed, SM008 no profile, SM009 not valid, SM022 changed, SM023 gone, SM026 archived, SM040 closed. New: **SM062** `waiver_not_opened` (409, detail = kind, returned as `fields {<kind>: "not_opened"}`), **SM063** `waiver_damaged` (409). SM022 may carry detail `waivers`, returned as `fields {waivers: "changed"}`.

**Tables** as in the Plan. All four have RLS and no direct reader or writer. `waiver_file`, `waiver_opening` and `waiver_signature` refuse update, delete and truncate for everyone (SM014). `waiver_opening.season_id` has no foreign key, so an empty season can still be deleted. Versions of `season_waiver` come from one sequence and never repeat.

**Club side** (`registrations.manage`; without it SM001)
- `app.add_waiver_file(p_org uuid, p_name text, p_bytes bytea) returns uuid`: name trimmed, 1-120, no invisible characters (SM009 `name`); 1 to 5242880 bytes starting `%PDF-` (SM009 `file`); 250 MB per club in all (SM009 `file_room`). The same name and bytes again: the file already there. Used by no season yet.
- `app.season_waivers_for_org(p_org, p_season) returns jsonb`: `[{kind, fileId, name, byteSize, childSigns, amountCents, version, updatedAt}]` in enum order. Season not the club's: SM023.
- `app.set_season_waiver(p_org, p_season, p_kind text, p_expected_version int, p_file uuid, p_child_signs boolean, p_amount_cents int) returns int`: version 0 = none yet; stale SM022 `waivers`; archived SM026; unknown kind SM009 `kind`; a file of another club, or unknown, SM009 `fileId`; `p_child_signs` null SM009 `childSigns`; amount 100-200000, required for `equipment` and null for the rest (SM009 `amountCents`). Nothing changed: same version, no audit entry.
- `app.remove_season_waiver(p_org, p_season, p_kind, p_expected_version) returns void`.
- Audit `season.waivers_changed`: `{name, waivers: [{kind, fileId, sha256, childSigns, amountCents}]}` before and after.
- `app.waiver_file_for_org(p_org, p_file) returns table (name text, bytes bytea)`: any file of this club; another's SM001.
- `create_season` with a copy copies the rows, pointing at the same files.
- `childSigns` has no default in the database. The app starts it on for `concussion` and `liability`.

**Sign-up**
- `app.registration_link` adds `waivers jsonb`: `[{kind, fileId, name, byteSize, childSigns, amountCents}]`; `[]` when none; null when the page is not open.
- `app.open_waiver(p_code text, p_file uuid) returns table (name text, bytes bytea)`: needs a profile; unknown code SM001; not open SM040; not a waiver this season uses now SM022 `waivers`. Writes one `waiver_opening` each time.
- `app.register_child(…, p_details jsonb default null, p_signatures jsonb default null)`. `p_signatures {wordingVersion 'waiver.sign.v<n>', papers: [{kind, fileId, childAsked, amountCents, answer, typedName, childTypedName, childTooYoung}]}`. A replay is answered as today, before any of these checks. Then, after the details:
  1. Season without waivers: `p_signatures` null or no papers, else SM022 `waivers`. Season with waivers: exactly one paper per waiver, and `fileId`, `childAsked` and `amountCents` equal to what is stored, else SM022 `waivers` (null included).
  2. Wrong shape, unknown key or bad `wordingVersion`: SM009 `signatures`. `declined` for any kind but `photo`: SM009 `answer`.
  3. `signed`: `typedName` trimmed, 2-100, at least two words with letters, no invisible characters (SM009 `typedName`). Child asked: `childTypedName` 1-100, readable in the same way, or `childTooYoung` true, never both (SM009 `childTypedName`). Child not asked: null and false.
  4. `declined`: all names null, `childTooYoung` false, no opening needed.
  5. `signed` needs an opening of that file, for that season, by the caller, in the last 24 hours: else SM062. The newest one is stored as `opened_at`.
- Signatures, sign-up and answers commit together. `sha256`, `child_name`, `signer_name` (the profile's), `signer_email` (from the sign-in account) and `signed_at` are set by the database.
- Audit `registration.waivers_signed`: `after {seasonName, orgName, childFirstName, childLastName, count}`; `[{kind, fileId, sha256, answer}]` only in `audit.entry_sensitive`, because registrars can read activity. No typed name or email in either.

**Reading signatures.** Not limited by the sign-up's status or the season's end.
- `app.my_waiver_signatures(p_child, p_registration) returns jsonb`: an active guardian of the child, else SM001. `[{kind, answer, fileName, typedName, childTypedName, childTooYoung, amountCents, childName, signerName, openedAt, signedAt, wordingVersion, sha256}]`. No email.
- `app.waiver_signatures_for_org(p_org, p_registration) returns jsonb`: `registration_details.read` and the club's own sign-up, else SM001. The same plus `signerEmail`.
- `app.season_waiver_signatures(p_org, p_season) returns jsonb`: same permission. `[{registrationId, childName, status, papers: [{kind, answer, childSigned: 'typed'|'too_young'|null, current: bool, signedAt}]}]`: every active sign-up, signed or not, and every ended one that signed something. `current` = the season still uses that file.
- `app.open_signed_waiver(p_registration, p_kind text, p_org uuid default null) returns table (name text, bytes bytea)`: `p_org` null = as guardian, else as that club, with the checks above. No signature, or `declined`: SM001. Recomputes the fingerprint; different from the signature's: SM063. Audit `registration.waiver_opened` each time, `after` as for signing without `count`; the kind only in `audit.entry_sensitive`.

**API** (`packages/contracts/src/api/waivers.ts`, `apps/api/src/routes/waivers.ts`). PDFs are sent as `application/pdf` with `cache-control: no-store` and `x-content-type-options: nosniff`.
- `POST /admin/orgs/:orgId/waiver-files`: raw PDF body, name URI-encoded in `x-file-name` -> 201 `{fileId}`. Too big or not a PDF: 422 `fields {file: "too_big" | "not_pdf" | "no_room"}`, stopped while reading. `GET /admin/orgs/:orgId/waiver-files/:fileId` -> PDF.
- `GET /admin/orgs/:orgId/seasons/:seasonId/waivers` -> `{seasonName, waivers}`; `PUT …/waivers/:kind {expectedVersion, fileId, childSigns, amountCents}` and `DELETE …/waivers/:kind?expectedVersion=` -> 200 the same.
- `GET …/seasons/:seasonId/waivers/signatures` -> `{signUps}`; `GET …/registrations/:registrationId/waivers` -> `{papers}`; `POST …/registrations/:registrationId/waivers/:kind/open` -> PDF.
- `POST /registration-links/waiver {code, fileId}` -> PDF. The open sign-up page adds `waivers`. `POST /registrations` adds optional `signatures`, as `p_signatures`.
- `GET /children/:childId/registrations/:registrationId/waivers` -> `{papers}`; `POST …/waivers/:kind/open` -> PDF.
- Limits: `WAIVER_UPLOAD_RULES` 10 a minute, 40 a day; `WAIVER_OPEN_RULES` (every PDF read) 30 a minute, 300 a day. PDFs being sent: 3 per person and 20 per API process, two minutes each, else 429.
- The registration page adds `can.seeWaivers`: `registration_details.read`, also after the details have closed.

**Words above the button**, version `waiver.sign.v1`, kept in `packages/domain/src/waivers.ts` by version: "By typing your name and tapping Sign, you sign this paper on screen instead of on paper, for <child> and <season>. We keep your name, the date and time, and the exact PDF you opened. If you want to sign on paper, ask <club> before you sign up." The equipment promise is part of the same version: "You agree to pay <amount> if the equipment is not returned."
