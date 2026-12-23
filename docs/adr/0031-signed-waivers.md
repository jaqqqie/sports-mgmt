# 0031. Signed waivers: what a signature is, where the PDFs live, how long we keep them

- Status: Accepted (2026-12-23, 049 plan gate; takes effect when 049 merges)
- Date: 2026-12-23
- Feature: specs/049-signed-waivers
- Extends: [0029](0029-child-details-and-hidden-addresses.md); related: [0007](0007-audit-logging.md), [0009](0009-consent-records.md)

## Context

- Clubs need parents to sign waivers during sign-up. The app had no file storage.
- The legal points below are **assumptions made from research, not legal advice**. A lawyer reviews them before go-live (`docs/release-blockers.md` row 51).

## Decision

**The PDFs are kept in Postgres** (`app.waiver_file`, 5 MB each), not in a file store. A row is never changed or deleted: a new PDF is a new row. The database computes each file's SHA-256 fingerprint.

**A signature is its own append-only row**: the file, its fingerprint, the typed name, the signed-in account and its email at that moment, the wording above the button, when the server sent that PDF to that person, and when it was signed. The audit entry, which no application role can change, holds the fingerprint again. To prove a version: hash the stored file, compare it with both.

**The server records the opening and refuses a signature without one.** The phone's word is not used.

**The club keeps sight of its signatures** after a sign-up or season ends. This differs from ADR 0029 (30 days), because a claim can come years later. It covers the signature only, never the child's details.

**No IP address or device details are kept** (rule II). Attribution rests on the emailed sign-in code, the order of steps and the times.

## The legal assumptions

### 1. A typed name is a valid signature. Confidence: high

- ESIGN, [15 USC 7001(a)](https://www.law.cornell.edu/uscode/text/15/7001): a signature may not be denied effect "solely because it is in electronic form". [7006(5)](https://www.law.cornell.edu/uscode/text/15/7006): a "sound, symbol, or process" adopted "with the intent to sign".
- Texas UETA, Bus. & Com. Code [322.007](https://texas.public.law/statutes/tex._bus._and_com._code_section_322.007) says the same. 322.005(b): both sides must have agreed to deal electronically, judged from context. 322.008(c): a record the sender stops people from storing or printing is not enforceable against them. [322.009(a)](https://texas.public.law/statutes/tex._bus._and_com._code_section_322.009): a signature is a person's if it was their act, shown "in any manner", including a security procedure.
- [*Aerotek v. Boyd*](https://caselaw.findlaw.com/court/tx-supreme-court/2129164.html), 624 S.W.3d 199 (Tex. 2021): secret credentials, a timestamp for each step, steps that can't be skipped, and a record the company couldn't alter proved the signatures. "Mere denials do not suffice."
- ESIGN's consumer disclosures (7001(c)) apply only where another law requires written information. We found none for a waiver, but did not search exhaustively.
- **So:** the sentence above the button states the intent to sign and to do so on screen, and the parent can save the PDF. Our sign-in is an emailed code, not a password as in *Aerotek*: someone who can read the parent's email could sign.

### 2. A parent probably can't sign away a child's injury claim. Confidence: high for businesses, medium for non-profit clubs

- [*Munoz v. II Jaz*](https://hallapproved.com/tx/cases/appeals/1993/2429584), 863 S.W.2d 207 (Tex. App.—Houston [14th Dist.] 1993): the Family Code "does not give parents the power to waive a child's cause of action for personal injuries". (The signer there was an older sister; the court reached the parents' power anyway.) The same power is now [Family Code 151.001(a)(7)](https://texas.public.law/statutes/tex._fam._code_section_151.001).
- *Paz v. Life Time Fitness*, 757 F. Supp. 2d 658 (S.D. Tex. 2010) followed it for a commercial business and, [as reported](https://agrilife.org/texasaglaw/2020/01/20/will-texas-courts-enforce-liability-waivers-signed-on-behalf-of-minor-children/), left non-profit community and school programs open. We found no Texas Supreme Court decision. (*Paz* was read secondhand.)
- A release of a party's own negligence must also say so expressly and be conspicuous: *Dresser v. Page Petroleum*, 853 S.W.2d 505 (Tex. 1993), read secondhand. That is about the club's PDF, not our screen.
- **So:** the app never says a waiver protects the club or gives up a child's rights. It offers no waiver text of its own. The admin is told that Texas courts may not enforce one against a child, and to have a lawyer or insurer approve it. A waiver still matters for the parent's own claims, for showing the risks were explained, and to insurers.

### 3. A child's typed name adds a little, and binds nobody. Confidence: high that it doesn't bind, medium on its value

- Majority is 18 ([Civ. Prac. & Rem. Code 129.001](https://texas.public.law/statutes/tex._civ._practice_and_remedies_code_section_129.001)); a minor's contract is voidable by the minor (general rule, secondary sources).
- [K&K Insurance's sample minor waiver](https://media.hometeamsonline.com/photos/baseball/FBLBASEBALL/Waiver_Minor.pdf) (2008) has a separate participant signature under "Understanding of risk". A sports insurance broker calls a place for the child to sign ["an absolute must"](https://sadlersports.blogspot.com/2014/11/electronic-signatures-on-waiver-release.html) (2014).
- Texas requires student and parent signatures on a concussion form, but only for school sport ([Educ. Code 38.152, 38.155](https://texas.public.law/statutes/tex._educ._code_section_38.155)).
- **So:** each club switches it on or off per waiver; on at first for concussion and liability. We record it as "typed on the parent's phone", with a way to say the child is too young. No account for the child (rule VI).

### 4. "Open, then sign" is close; a bare "I agree" is not. Confidence: medium

- The broker above: "stronger than simply clicking 'I Agree'", with the parent's full name. It also says carriers generally accept electronic waivers. This is 2014 and one broker; no current insurer rule was found.
- [Trade guidance](https://www.sportsdestinations.com/management/insurance/signing-understanding-pros-and-cons-waiver-and-10881) (2016): a document separate from the registration form, time to read it, and a new one each registration period. [AYSO](https://wiki.ayso.org/wiki/New_Season_Waivers) signs electronically, every year.
- **So:** one signature per PDF, a full typed name each time, the server's record of the opening, and new signatures every season. We don't claim the parent read to the end.

### 5. Keep a signature until the child turns 24. Confidence: medium

- The two years for injury claims ([16.003](https://tcss.legis.texas.gov/resources/cp/htm/cp.16.htm)) don't run while the person is under 18 (16.001), so a child can sue until about 20. Claims with no period of their own have four years ([16.051](https://texas.public.law/statutes/tex._civ._practice_and_remedies_code_section_16.051)), so until 22. K&K's form says at least 7 years, longer after a serious injury. [Western Washington University](https://recmgmt.wwu.edu/agreements-hold-harmless-minors-under-age-18) keeps minors' releases 6 years past 18.
- Some abuse claims have 30 years (16.0045). A waiver would not answer one, so it is not used here.
- **So:** 24. Nothing can fall due for six years, so no deletion job is built now. It must exist, with a legal hold (rule III), before the first is due.

## If the lawyer disagrees

| Point | What changes |
|---|---|
| 1 | The sentence above the button (new wording version), or a drawn signature beside the name: one screen, one column |
| 2 | Words on two screens |
| 3 | The switch's starting value, or remove it. Old rows stay |
| 4 | A tick, initials, or reaching the last page: the sign screen, one column |
| 5 | One number in a job not yet built |

Signatures already given can't be upgraded: families would sign again.

## Alternatives considered

- **Supabase Storage.** Its files are [not in the database backups](https://supabase.com/docs/guides/platform/backups), so a restore could leave a signature without its PDF, and it is a second system with its own access rules. It suits 10f's photos and children's documents, which are many, sensitive and deleted on schedule; 10f decides that. Moving the waivers there later changes one table and two functions.
- **An e-signature service.** Children's names would leave the system (rule IX), and it costs per signature.
- **Stamping the signature into a copy of the PDF.** One file per family and a new dependency; the record already proves the same.

## Consequences

- Files count toward the database's size. Measured on this machine: 5 MB written in 79 ms, read in 54 ms, the same bytes back; ten reads at once used about 110 MB of memory.
- So a club may store 250 MB in all, and one API process sends at most 20 PDFs at once, 3 per person. Both limits are constants, chosen without a load test.
- `signed_at` is when the sign-up was sent, not the tap on Sign; the opening is at most 24 hours before it.
- Copying a season copies its waivers without listing them in the audit. Each signature carries its own fingerprint.
- Statute text was read from mirrors and may lag the official code.
- A blank PDF is the club's own, but it is shown only to people who can sign it or who run the club.
