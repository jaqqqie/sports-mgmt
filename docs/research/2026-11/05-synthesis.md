# Research synthesis (round 1)

- Date: 2026-11-27
- Reads: `00-first-pass-review.md`, `01-competitors.md`, `02-domain-rules.md`, `03-compliance.md`, `04-architecture.md`
- Purpose: the decisions and inputs to carry into `/speckit-constitution`, the product brief, and the first feature's plan.

## 1. What we're building, sharpened

A league-first platform for volunteer-run youth sports, launching with Texas youth tackle football. Registration, payments and messaging are **table stakes**. What would set us apart, where the research shows real gaps:

1. **Multi-guardian households.** Every guardian gets their own login, preferences and full access to the child's record, with no primary-account bottleneck. This is a documented SportsEngine complaint (01 §3a) and the founders' top pain. Texas law makes equal access the default unless a court order limits it (02 §2.5).
2. **Messages that actually arrive.** SMS, push and email, with urgency tiers, delivery tracking, and acknowledgement for safety alerts. Competitors rely on in-app messages and email (01 §3b).
3. **Eligibility verified once, provable later.** A per-child verification record with an audit trail, a short retention window for the source images, and a legal hold (03 §4). The sales promise is "a verified record is always available," not "the document is always available."
4. **Game-day compliance across a league.** Minimum-play counting and weigh-ins, verified across organizations and working offline. Today only two tiny single-team apps exist (01 §3d). **Risk:** PlayMetrics is now Pop Warner's official technology provider, with "game-day management" (01 §2), so check it in a demo.
5. **League-wide compliance view.** Background checks and certification expiry rolled up across member organizations. Background checks alone are table stakes (01 §3e).
6. **Migration help during the consolidation.** Sports Connect and SportsEngine are now both owned by PlayMetrics. AYSO is starting fresh without importing its old data, and the 2027 shutdown of Sports Connect is unconfirmed (01 §4).

## 2. Corrections to the business plan

| Plan says | Research says | Source |
|---|---|---|
| PlayMetrics is soccer/club-focused | It owns Sports Connect (since June 2025) and SportsEngine (since May 2026), and is Pop Warner's official provider (since June 2026) | 01 §4 |
| SportsEngine fee is 3.75% + $1.75; HQ costs $58/mo | 3.25% + $2.00 per installment; $69/mo or $749/yr. Our fee advantage on a $500 registration nearly disappears ($18.30 vs $18.25) | 01 §4 |
| TeamLinkt fee is 4.15% + $0.30; TeamSnap's floor is ~$599/yr | Neither could be verified | 01 §4 |
| SB 2420: confirm its status | In force and enforced since a court lifted the block on June 4, 2026; the app must read app-store age and consent signals | 03 §1 |
| 0.5-point processing markup, passed on to families | Risky under Texas's surcharge ban (604A.0021) and card-network rules; needs counsel | 03 §2 |
| Stripe Connect Express with destination charges | Stripe now steers new platforms to Accounts v2. Direct charges, with Stripe holding fees and losses, put refund and chargeback risk on each organization rather than on us, and remove the $2/account monthly and per-payout fees. This trades away the processing-markup revenue line (see the decision in §4) | 04 §2.5 |
| Accessibility audit in Year 2 | City parks & rec customers face DOJ deadlines in April 2027 and April 2028, so make WCAG 2.1 AA a release requirement | 03 §1 |
| Background checks in Year 2, on the Pro tier | Competitors treat them as table stakes. The founders' notes put them in the MVP | 01 §5 |

## 3. Constitution inputs (candidates to discuss, not decided)

Merged from 03 §5, 04 §2 and 00 §4. These are the ones that look non-negotiable:

1. **Tenant isolation.** RLS on every table. Cross-organization access exists only through explicit, scoped grants (e.g. a verification assignment). Tested by a persona × table matrix in CI.
2. **Data minimization and a sensitivity split.** Collect no SSNs. Every new field states its purpose. Sensitive fields live in separate tables (`player_private`, `documents`) that coaches can't read.
3. **Two-tier documents and retention enforced in code.** Short-lived images, a durable verification record, legal holds, and deletion jobs that leave receipts. The published policy must match what the system does.
4. **Append-only audit.** Every change to eligibility, weight, play counts, money and roles is logged, and so is every view of a document. Sideline data is stored as events; corrections are new events.
5. **Equal guardians by default.** Restrictions apply only through an admin-entered court-order flag with the order on file.
6. **Safe adult-to-minor communication.** No accounts or messaging for minors in v1, and no one-on-one adult-to-minor channels. A way to report a concern ships with messaging.
7. **Consent is data.** Consent is recorded per guardian, per channel and per purpose, with a timestamp and the wording version. Operational and marketing messages are kept apart, and opt-outs take effect immediately.
8. **No card data, no custody of funds.** Payment pages are Stripe-hosted, the organization is the merchant of record, and the platform never holds families' money.
9. **No child data to third parties.** No ads, sponsors, analytics or AI providers receive it. The help bot gets documentation and the question only, with personal details removed.
10. **League rules are versioned settings.** Rule sets are layered (national, league, local) and carry effective dates. A game is judged by the rules in force on its date.
11. **Accessibility is a release requirement** (WCAG 2.1 AA).
12. **Background checks are stored as status only.** The background-check partner runs the consent and adverse-action steps required by the FCRA (Fair Credit Reporting Act).

## 4. Decisions only the founders can make

1. **Monetization:** a free tier plus a per-registration fee (plan), a yearly subscription for every organization (notes), or a hybrid. The architecture supports all three, so this is a business choice, not a technical one.
2. **Processing markup vs direct charges:** the plan's 0.5-point markup only works with destination charges, where the platform carries refund and chargeback risk. Direct charges remove that risk and that revenue.
3. **MVP scope and order.** Plan order: registration, payments, the parent app, rosters, scheduling and messaging, then the tackle module. The notes also want background checks and financial reporting. With one part-time founder, pick a sequence of small releases.
4. **Document retention defaults,** within the two-tier model.
5. **Is cheer in v1?**

## 5. Before or alongside the constitution (external)

- Get the **current HCYFL rulebook**, the league's affiliation (and whether that affiliation requires a particular platform), and any notice HCYFL has received about leaving Sports Connect (01 §6, 02 §5).
- Get a **real Sports Connect export** from the Chargers, for the importer and as realistic test data (04 §2.8).
- **Demo PlayMetrics** (Pop Warner configuration) to see whether it does minimum-play counts or weigh-ins.
- **Talk to counsel.** The questions in 03 §6 cover COPPA operator status, money transmission, fee pass-through, TCPA/10DLC sender identity, and whether any rule requires keeping the documents themselves.
- **Ask Twilio how SMS registration (10DLC) works** when the platform texts on behalf of many organizations. Lead time is 2–4 weeks, and registration must be done before the pilot's first text.

## 6. Technical direction to carry into the first plan (04)

*Amended by §7 (mobile-first): no Next.js app at first; the API is its own service.* Keep Expo, Supabase Postgres and Stripe Connect, but: put a TypeScript API and a worker in front of every money, eligibility and cross-organization write; model authorization as relationship tables checked by Postgres functions that both RLS and the API use; store sideline data as append-only events and run a PowerSync spike (fallback: an expo-sqlite outbox); build notifications in-house on an outbox, sending SMS only for urgent messages; pnpm/Turborepo monorepo; pgTAP, Vitest, Playwright and Maestro for tests. 04 §4 lists the spikes to run before committing (Stripe configuration, offline sync, RLS performance, 10DLC, document scanning, import). 04 §5 lists the 12 ADRs the first plan should write.

## 7. Mobile-first (founder direction, 2026-11-27)

**Direction:** the phone app is the product. Most management, admin work included, happens on the phone. A browser portal comes later, as an option for some admin work. This changes parts of 04, which assumed a Next.js admin web app from day one.

**What changes**

1. **One client codebase: Expo, with Expo Router.** Build every screen, admin screens included, in the Expo app. When the browser portal arrives, use Expo Router's web target (react-native-web), so it reuses those screens and adds wider layouts. Don't start a separate Next.js app now. A Next.js app may still make sense later for SEO-heavy public league sites; that is a later ADR. *Unverified: how mature Expo Router's web output is for data-heavy admin tables. Check it in the spike.*
2. **The API can't live inside Next.js.** 04 put the TypeScript API in Next.js route handlers. With no web app at first, the API becomes its own small service (e.g. Hono or Fastify on Render/Fly), next to the worker or merged with it. Both the phone and, later, the browser portal call it. Monorepo: `apps/mobile`, `apps/api`, `apps/worker`, later `apps/web` only if Expo web isn't enough.
3. **Admin tasks have to be designed for a phone.** Each admin flow gets a phone design, not a scaled-down desktop page:
   - Season setup, divisions, fees and registration forms: step-by-step wizards and sport templates, not a dense form builder.
   - Document review: a camera-quality image viewer with an approve/reject checklist, one child at a time, with a queue.
   - Rosters and team assignment: drag or tap to assign, with filters. Big bulk edits wait for the browser portal.
   - Finance: summary cards on the phone (collected, owed, refunds, payouts). Detailed reports export as CSV/PDF through the share sheet, to email or Files.
   - Import from Sports Connect/SportsEngine: pick a CSV from Files or email attachments, map columns step by step. Large imports may stay a founder-assisted or browser task.
   - Stripe onboarding: Stripe's hosted onboarding opens in an in-app browser and returns to the app through a deep link.
4. **Parents who don't have the app yet.** Registration usually starts from a link in a text or flyer. Decide whether that link (a) opens the app or sends the parent to the store first, or (b) opens a small web registration flow built from the same Expo screens. (b) removes the install step from first contact. It also means a minimal web target exists from the first release, limited to public registration and a few deep-link pages. **A founder decision.**
5. **App-store work moves earlier.** Phone-only means:
   - Store review is on the critical path for every release. Use EAS Update for JS-only fixes, within store rules.
   - Texas SB 2420 age-signal handling applies from launch (03).
   - Store privacy labels and data disclosures are needed before the pilot.
   - Paying for real-world services (registrations) outside in-app purchase is allowed (Apple guideline 3.1.3(e), plan §9.1). The org's yearly platform subscription is a B2B service; whether it's billed in the app needs a check against the store rules. Safest is billing it by Stripe invoice or a link, not an in-app purchase screen.
6. **Payments in the app:** Stripe's React Native SDK (Payment Sheet, Apple Pay, Google Pay) for registration and in-season payments; this fits direct charges on the org's account (04 §2.5).
7. **Offline and devices matter more.** Coaches and registrars will work from fields and gyms. The offline spike (04 §4) now covers the admin views used away from Wi-Fi (rosters, eligibility status, emergency contacts). The weigh-in station needs a tablet layout.
8. **Push becomes the main channel.** SMS stays the fallback for urgent messages and for guardians who haven't installed the app or have push turned off. Keeping tiers and delivery tracking (04 §2.4) matters even more.
9. **Login and MFA on the phone.** Email OTP or magic link, plus device biometrics to unlock. Admin MFA (TOTP, or passkeys if Supabase supports them, which 04 left unverified) must work entirely on the phone, including recovery when a phone is lost.
10. **Accessibility applies to the native app.** WCAG 2.1 AA (03) plus platform accessibility: Dynamic Type, VoiceOver/TalkBack labels, contrast in both themes. Big tap targets suit sideline use anyway (plan §4).

**Constitution candidate:** *Mobile-first: every user-facing capability, admin included, ships usable on a phone first. The browser portal is an added surface, never the only place a task can be done. Exceptions (e.g. very large imports) are named in the feature's spec.*

**New ADRs (adds to 04 §5):** client platform and code sharing (Expo Router, and when web arrives); API hosting outside Next.js; public registration-link flow (app vs web); app-store release and OTA update policy.

## 8. Research gaps

- Reddit, and the full Capterra/G2 review pages, were unreachable.
- No public HCYFL rulebook.
- Basketball equal-time rules.
- Which background-check vendors HCYFL associations use.
- Whether Sports Connect supports a second guardian (test it on a sandbox account).
- "Coach Halo" (cited in the plan) wasn't found.
