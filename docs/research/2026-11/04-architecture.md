# Stack and Architecture Research: Youth Sports Management Platform

**Date:** 2026-11-27 · **Scope:** read-only research to inform the feature plan and ADRs · **Inputs:** `docs/beginnings.md` (founder notes) and the business plan, §3 (product) and §9 (stack/build plan).

**Legend.** **[E]** = evidence, cited in §6 (all accessed 2026-11-27 unless noted). **[O]** = my opinion or judgment. Prices are US list prices on the access date.

---

## 1. Summary and recommendation

**Keep the proposed stack's core: Expo + Next.js + Supabase Postgres + Stripe Connect. Change five things.**

1. **Supabase is the database and auth platform, not the whole backend.** Put every money, eligibility and cross-org write behind a typed TypeScript API layer: Next.js route handlers/server actions, plus one small worker service for heavy and scheduled jobs. Keep RLS on every table as the second line of defense and as the guard for direct client reads. Edge Functions handle only thin webhooks. They are limited to 2 s CPU and 256 MB per worker [E: Supabase limits], so imports, PDFs, OCR and fan-out do not belong there.
2. **Authorization lives in Postgres as relationship tables plus `SECURITY DEFINER` check functions.** RLS and the API both call the same functions. Do not adopt OpenFGA/Cerbos/Oso in year 1. Back it with a generated persona × table pgTAP test matrix.
3. **Change the payments model in the plan.** For new platforms Stripe now recommends Accounts v2 / controller properties over the legacy Express/Standard/Custom types [E: Stripe accounts]. The org is the merchant of record for its families, so the better default is:
   - **direct charges with an application fee**;
   - `fees_collector=stripe` and `losses_collector=stripe` on each org's account.

   With this setup the platform does not hold refund or chargeback liability, and it does not pay the $2 per active account plus 0.25% + $0.25 per payout that the plan budgeted [E: Connect pricing]. The org's yearly subscription is billed to the same Account through its Customer configuration [E: Stripe SaaS v2]. Destination charges + Express (the plan's choice) still work; the trade-offs are in §2.5.
4. **Design sideline data as append-only events.** Play counts and weigh-ins are logs, not editable counters. Then spike **PowerSync** (Supabase-native, Sync Streams GA May 2026, Pro $49/mo) [E], with an **expo-sqlite outbox** as the fallback. Avoid WatermelonDB (maintenance slowing) and ElectricSQL (joined Databricks in Aug 2026; future unclear) for now [E].
5. **Build notifications in-house on a Postgres outbox, with SMS only for the urgent tier.** SMS dominates variable cost: about $0.012–0.013 per segment including carrier fees [E: Twilio]. Knock's paid tier jumps from free to $250/mo [E]. Novu Pro ($30/mo) is the fallback if building costs too much [E].

**Confidence:**

| Area | Confidence | Why |
|---|---|---|
| Core stack | High | Well-trodden; fits relational and reporting needs |
| Authz approach | Medium-high | Standard pattern; risk is RLS performance at depth |
| Payments model | Medium | Needs a Stripe platform-profile review. The Express dashboard on v2 with Stripe-owned losses is **preview** (`2026-06-24.preview`) [E] |
| Offline sync | Medium-low | Needs a spike |
| 10DLC / ISV SMS registration | Low | Needs vendor confirmation |

---

## 2. Topics

### 2.1 The proposed stack, critically

**Current versions [E]:**
- **Expo:** SDK 56 shipped 2026-05-21 with React Native 0.85 and React 19.2. SDK 57 (RN 0.86) exists and fixes an SDK 56 Hermes memory regression, so start on SDK 57. Expo Go lags new SDKs, so plan on development builds from day 1. PowerSync also requires them.
- **Next.js:** 16.x; 16.4 is the latest seen.

**Fit for the team and domain [O]:**
- The data is relational: league → org → season → division → team → roster, plus households, guardians, registrations, ledger and payouts. Postgres is right. The plan is right to reject Firestore for reconciliation and reporting.
- Supabase removes most ops for two people: auth, storage, backups, pooler, pg_cron, queues, a local dev stack and pgTAP.
- Expo plus Next gives one TypeScript language with shared types and domain rules.

**Supabase limits [E unless marked]:**

| Area | Finding | Implication [O] |
|---|---|---|
| RLS performance | The docs' advice: index policy columns; wrap `auth.uid()`/`auth.jwt()` in `(select …)` so it runs once per statement; use `SECURITY DEFINER` functions (with `search_path=''`) for cross-table checks; always specify `TO authenticated`. Mutually referencing policies cause infinite recursion (42P17). JWT claims are stale until the token refreshes. | Deep hierarchies (league→org→team→player→guardian) must resolve through a few indexed membership lookups, not chained joins inside each policy. Don't put role grants in JWT claims: revocations (a coach removed from a team) would lag for up to the token lifetime. |
| Other RLS pitfalls [O] | Views bypass RLS unless created `security_invoker`. The service-role key bypasses everything. Realtime `postgres_changes` checks RLS for each subscriber. | Lint for these; use Realtime Broadcast for live game-day views. |
| Auth: MFA | TOTP and phone MFA; enforce with a restrictive `aal2` policy. Phone MFA is an add-on at $75/mo for the first project. I could not confirm WebAuthn/passkey support. | Require TOTP MFA for treasurer, registrar, league and platform admins via `aal2` policies on money and document tables. |
| Auth: SSO | SAML SSO on Pro: 50 SSO MAU included, then $0.015/MAU. | Leagues rarely run IdPs; SSO is a year-3 item. |
| Auth: phone login | Needs your own SMS provider. Twilio Verify is $0.05 per success plus about $0.0083 per SMS [E]. | Use email OTP / magic link as the primary login; it is free. |
| Auth hooks | A custom access token hook is available on Free and Pro. | Use it for a coarse claim only (e.g. `platform_admin`). |
| Storage | Access is RLS on `storage.objects`. Signed URLs skip policy checks at download time; Storage checked the policies when it issued the URL. Data is encrypted at rest (AES-256, platform-wide). Signing-key rotation can revoke URLs. **I found no per-object access audit log.** No built-in malware scanning found. | Issue very short-TTL signed URLs from the API after an authz check, and write your own `document_access_log`. See §2.6. |
| Edge Functions | 256 MB memory, **2 s CPU** per worker, 150 s idle timeout, 400 s wall clock on paid plans, 20 MB bundle. | Fine for Stripe and Twilio webhooks. Not for imports, PDF reports, OCR or large fan-out. Use a worker: Render Starter $7/mo or Fly ~$3–6/mo [E]. |
| Pricing | Pro $25/mo: 100k MAU (then $0.00325/MAU), 8 GB DB, 250 GB egress, 100 GB storage, $10 compute credit (covers Micro). Small $15, Medium $60, XL $210. PITR $100/mo per 7 days. Team $599 adds SOC 2 reports. | See §2.10. |
| Lock-in / exit [O] | Low to medium. Postgres dumps cleanly. `auth.users` holds bcrypt hashes and can be migrated. Storage is S3-compatible. The sticky parts are `auth.uid()` inside policies (shim with a GUC), Deno Edge Functions, and Realtime. | Keep business logic in the TS API and SQL migrations in the repo, and exit stays a weeks-long job, not a rewrite. |

**Alternatives:**

| Option | Gives | Gives up / costs |
|---|---|---|
| **A. Supabase as recommended** (DB/Auth/Storage + TS API + worker) | Least ops, local stack, pgTAP, RLS defense in depth | Supabase-specific auth/storage glue; MAU overage at scale |
| **B. Managed Postgres (Neon Launch ~$0.106/CU-hr + $0.35/GB [E], or RDS) + Hono/Fastify API on Render/Fly ($7–25/mo [E]) + auth vendor** (WorkOS AuthKit free to 1M MAU, SSO $125/connection [E]; Clerk Pro $25/mo, 50k MRU free [E]; or self-hosted Better Auth) + S3 + GuardDuty | Full control and a clean exit; authz purely in app code; cheaper auth at large MAU (WorkOS) | You build storage policies, a local dev stack, migrations tooling and auth wiring; no RLS safety net unless you add it yourself. Roughly 3–6 extra weeks for two developers [O]. |
| **C. Firebase (Firestore)** | Fastest start; native offline | The plan's reasons still hold: no joins or SQL reporting, hard financial reconciliation, security rules worse than RLS for a deep hierarchy, harder buyer due diligence. **Reject.** [O] |

The verdict is A. Revisit B only if Supabase MAU or Auth costs or limits bite after about 300k MAU.

### 2.2 Multi-tenancy and authorization model

**Recommendation [O]: ReBAC modeled in Postgres tables, enforced twice, by RLS and by the API, through one set of SQL functions.**

**Data model:**
- `scopes`: a polymorphic tenant tree (`league`, `org`, `team`) with `parent_id`, or three tables plus a closure table `scope_ancestors(ancestor_id, descendant_id)` for O(1) "is X under Y".
- `memberships(user_id, scope_id, role, status, valid_from, valid_to)`. Roles: `platform_admin` (flag, not a membership), `league_admin`, `org_admin`, `registrar`, `treasurer`, `coach`, `team_manager`/`team_parent`.
- `guardianships(guardian_user_id, player_id, relationship, can_view, can_edit_profile, can_pay, can_receive_comms, can_pickup, restricted_reason, verified_by, valid_to)`. This supports multiple guardians per child, all equal by default; it fixes the founder's "only one parent can update" pain point. A custody restriction is a row-level flag set by an org admin with a reason and an audit trail. It can also be a deny row (`guardian_restrictions`) that hides a specific guardian, or specific fields such as address, from another guardian.
- **Cross-org verification:** the league creates `verification_assignments(event_id, verifying_org_id, verified_org_id, scope = 'weigh_in', window)`. Verifiers get access only to the weigh-in records of that event within that window, and **never** to the eligibility documents. Verification is a signed row (`verified_by_user`, `org`, `timestamp`); once both orgs sign, the official weight locks for the season through a trigger.
- **Field-level sensitivity:** split tables by sensitivity, e.g. `players` (name, grade) vs `player_private` (DOB, address, medical) vs `documents`. A coach sees `players` for their team; only registrars and guardians see `player_private`. RLS is row-level, so a table split is the reliable way to get column-level control.

**Enforcement:**
- `authz` schema with `STABLE SECURITY DEFINER` functions: `authz.has_scope_role(scope_id, roles[])`, `authz.can_read_player(player_id)`, `authz.is_guardian_of(player_id, permission)`. Policies call `(select authz.…)` and rely on indexed `memberships(user_id, scope_id)` and `guardianships(guardian_user_id, player_id)`.
- The API runs user requests **as the user** (the user's JWT goes to PostgREST/SQL), so RLS still applies. The service role is used only in the worker and in explicit, audited admin operations.
- Audit triggers on money, eligibility and membership tables write to an append-only `audit_log`.

**Why not a policy engine now [O]:**
- OpenFGA (Apache-2.0, self-hosted tuple store) and Cerbos (free OSS PDP; Hub from $25/mo) [E] add a second source of truth.
- Keeping relationship tuples in sync with Postgres is a real bug class, and the engines don't filter SQL lists natively the way RLS does.
- Revisit if you get many-league custom role definitions or need authorization outside Postgres.

**Testing tenant isolation:**
- pgTAP via `supabase test db`, plus Basejump `supabase_test_helpers` for test users, `authenticate_as` and `tests.rls_enabled()` [E].
- Seed two leagues × two orgs × two teams with sibling and split-custody households.
- Generate a **persona × table × operation** matrix, e.g. coach of team A1 SELECT `player_private` → expect 0 rows.
- CI fails if any table in `public` lacks RLS or a policy, or if any view lacks `security_invoker`.
- Add API-level integration tests with the same personas, and run Supabase's security and performance advisors in CI [O].

### 2.3 Offline-first sideline tools

**Domain design [O], which matters more than the library:**
- Each tap writes a `play_event(id uuid, game_id, player_ids[], quarter, recorded_by, device_id, client_ts, kind)`. Corrections are compensating events, not edits.
- The count is derived. Merging two devices is a set union, so there are no conflicts.
- "Two people track the same game" becomes a UI rule: one **official tracker** per team per game; others are observers whose events show as a diff the official tracker can accept.
- Weigh-ins are append-only measurements. "Official" is a server-side state transition that needs both orgs' signatures, so it can't be finalized offline.

**Options:**

| Option | Status [E] | Fit [O] |
|---|---|---|
| **PowerSync** | Supabase integration; RN/Expo SDK, needs a dev build; Sync Streams GA May 2026. Free: 50 peak clients. Pro: $49/mo for 1,000 clients and 30 GB synced. Self-hosted Open Edition free. | **Best fit.** Partial sync of "my team's roster + today's game" down to SQLite, with an upload queue through your API (which enforces authz). |
| expo-sqlite (+ Drizzle) + custom outbox | Mainstream in 2026 (e.g. Rocket.Chat moved to Drizzle + expo-sqlite) | **Fallback.** Viable because the data is append-only: pre-download rosters before the game, queue events, POST idempotently. About 1–2 weeks to build. |
| Zero (Rocicorp) | 1.0 GA in March 2026, now at 1.10+; supports RN/Expo. Offline-write support not confirmed. | Good for online-reactive web apps; weak for "no signal at the field" unless offline writes are confirmed. |
| ElectricSQL | Joined Databricks 2026-08-11; OSS stays open. A competitor (RxDB) reports that Electric Cloud is shutting down; Electric's blog doesn't say so. | Avoid until clarified. |
| WatermelonDB | Maintenance slowing; Expo SDK 54+ needs community plugins. | Avoid. |
| Replicache | Superseded by Zero. | No. |
| Supabase-native | supabase-js has no offline persistence. | Realtime is useful only for live viewing (Broadcast). |

### 2.4 Notifications

**Architecture [O]:**
- `notifications` (intent: org, audience query, urgency tier, template, payload), fanned out to `deliveries(recipient, channel, status, provider_id, attempts, cost)` via a Postgres queue (Supabase Queues/pgmq or a `SKIP LOCKED` table) and the worker. I did not re-verify pgmq or pg_cron availability today.
- **Tiers:**
  - `urgent` (weather/heat cancellation, location change): push + SMS + email, ignores quiet hours.
  - `important` (payment due, eligibility missing): push + email, SMS only if the user opted in.
  - `digest` (newsletters): email or in-app only.
- Per-user preferences per channel × category; urgent can't be fully muted, but its channel can be changed.
- Delivery tracking: Expo push receipts; Twilio status callbacks; email provider webhooks. Retry, then fall back to the next channel if push isn't delivered within N minutes.

**Providers and limits [E]:**
- **Expo push:** free; limit 600 notifications/s per project.
- **Twilio SMS:** $0.0083/segment, plus carrier fees of $0.0035–0.005 (≈ $0.012–0.013 total). MMS $0.022 plus fees.
- **10DLC:** brand $4.50 (low-volume) or $46 (standard, includes vetting); campaign vetting $15; campaign fee $1.50–10/mo.
- **Email:** SES ~$0.10 per 1,000; Postmark $15/10k; Resend $20/mo tier (sources disagree on volume).
- **Knock:** free for 10k messages/mo, then $250/mo + $0.005/message.
- **Novu:** free for 10k runs; Pro $30/mo for 30k runs, then $1.20/1k.
- **OneSignal:** free mobile push capped at 1,000 MAU from Sept/Oct 2026; Growth ~$19/mo + per-MAU.

**Verdict [O]:**
- Build it in-house: about 1–2 weeks, and the urgency/role logic is product-specific anyway.
- Keep the provider interface swappable. Novu is the fallback if preferences and digests get expensive to maintain.
- Knock and Courier cost too much at this budget.

**10DLC implications [O + unknown]:**
- The platform sends on behalf of many orgs. Under carrier ISV rules each org may need its own brand registration if messages carry the org's name. Verify this with Twilio.
- Alternatives: one platform brand with a "notifications" campaign, or toll-free verified numbers.
- Either way: capture explicit SMS opt-in with consent text and a timestamp per phone, honor STOP/HELP, and never send marketing over the transactional campaign.
- Budget 2–4 weeks of registration lead time before the pilot.

### 2.5 Payments architecture

**Account configuration [E]:**
- Stripe marks the legacy types as deprecated for new platforms and points to Accounts v2 / controller properties.
- The controls are `dashboard` (`full` | `express` | `none`), `fees_collector` and `losses_collector`.
- Since 2026-06-24 (preview API), an Express dashboard can use `fees_collector=stripe` and `losses_collector=stripe`, which means Stripe absorbs negative balances.
- With `losses_collector=application` and `dashboard=none`, the platform must collect KYC itself.
- Accounts v2 lets one Account carry both the **Merchant** configuration (accepts payments) and the **Customer** configuration (pays your subscription).

**Charge types [E]:**
- **Direct:** the connected account is merchant of record; refunds and disputes debit the connected account; Stripe recommends it for SaaS platforms.
- **Destination:** the platform is merchant of record; refunds and disputes debit the platform; recommended for marketplaces. Stripe advises application-owned fees and losses with it.
- **Separate charges and transfers:** for multi-party splits only.

**Recommendation [O]:** direct charges with `application_fee_amount`, on Accounts v2 Merchant + Customer, with `fees_collector=stripe` and `losses_collector=stripe`.

| | **Direct, Stripe-owned fees/losses (recommended)** | **Destination + Express, platform-owned (the plan)** |
|---|---|---|
| Merchant of record | The org; the org's name on statements | The platform; `on_behalf_of` can change the descriptor |
| Refunds/chargebacks | Debit the org's balance | Debit the platform, which then tries to reverse transfers |
| Platform liability | Little | Full negative-balance and fraud liability |
| Connect fees | None; Stripe bills the org [E] | $2/active account/mo + 0.25% + $0.25 per payout [E] |
| Fee control | Application fee only | Full pricing control and margin on processing |
| Families' saved cards | Stored per org | Stored on the platform; reusable across orgs |
| Risk | Express on v2 + Stripe losses is preview | GA and well-documented |

The deciding argument [O]: season cancellations cause refund waves, and volunteer boards change hands. Carrying their losses on a two-person balance sheet is the bigger risk.

**Payment plans [O + E]:**
- Option 1: save the payment method with a SetupIntent at registration. The worker then creates off-session PaymentIntents on schedule, with your own dunning and SCA retry links. No Billing fee.
- Option 2: Stripe Billing subscription schedules, 0.7% of volume [E].
- Use **Invoicing** (0.4% per paid invoice [E]) for ad-hoc mid-season charges where a hosted invoice page helps.
- Push ACH (0.8% capped at $5 [E]) for fees over about $150.

**Refunds and credits:**
- Refund through the API with `refund_application_fee` set per policy.
- Keep an internal **ledger** (double-entry `ledger_entries` per household and org) as the source of truth for credits, scholarships, sibling discounts and reporting. Reconcile it against Stripe balance transactions nightly.

**Platform fee and pass-through:**
- The org can absorb the fee or pass it to families as a line item.
- Card surcharging has network caps and some state restrictions. Get legal review before calling it a "surcharge"; a flat "technology/service fee" on all payment methods is the common pattern (SportsEngine does this).

**Org yearly subscription:** a Stripe Billing subscription on the org's Account through its Customer configuration.

| Model | How it works | Trade-off |
|---|---|---|
| (a) Free tier + per-registration platform fee (the plan) | Revenue scales with registrations | Zero friction to adopt |
| (b) Annual subscription (founder notes) | Predictable revenue | Upfront ask of volunteer boards |
| (c) Hybrid | Free core, paid Pro/League tier yearly, plus a small per-registration fee | The data model supports all three; make the tier/price a setting, not code |

### 2.6 Documents

**Upload flow [O]:**
1. On the phone: expo-image-picker or document-picker, compress on-device.
2. The API checks authz and issues a signed **upload** URL into a `quarantine/` bucket.
3. The worker scans the file. Supabase has no native scanning that I could find. Options: ClamAV in the worker container (free, but RAM-heavy at ~1 GB+), or S3 with GuardDuty Malware Protection ($0.09/GB scanned + per-object fee; free tier 1 GB / 1,000 requests) [E].
4. The worker re-encodes images, **strips EXIF/GPS**, and moves the file to `documents/` with a DB row (`player_id`, `type`, `status`, `retention_until`, `sha256`).
5. Downloads go through the API: authz check, a ≤60 s signed URL, and a write to `document_access_log`.

**Volume:** about 220 families × 3 docs × ~1.5 MB ≈ 1 GB/season, so cost is trivial.

**OCR/extraction:**
- v1: human review with a checklist UI.
- Later: extraction (address match vs county list, grade, DOB) through a vision model or AWS Textract, but only under a no-retention data agreement, because this sends minors' documents to a third party.
- This conflicts with the plan's "children's data out of prompts" principle, so it needs its own ADR.

**Retention:**
- A per-league policy, e.g. season end + 12 months, sets `retention_until`.
- A nightly pg_cron/worker job deletes the objects, writes a tombstone row (type, date, deleted_by_policy) and honors a `legal_hold` flag.
- Publish the schedule (the amended COPPA Rule requires a written retention policy, per the plan).

### 2.7 AI help assistant

**Docs from day one [O]:**
- Write help docs as MDX in the repo (`docs/help/<area>/<task>.mdx`). One task per article with a question-style H2 per step.
- Frontmatter: `audience` (parent/coach/registrar/treasurer/league_admin), `feature`, `app_version`, `last_verified`, `escalate_if`.
- The PR checklist requires a doc update for any user-visible change, and CI checks for broken links and stale `last_verified`.

**Retrieval [O]:**
- At under about 150k tokens of docs, skip the vector DB: put the full corpus in a **prompt-cached** system prompt.
- Model pricing [E]: Claude Haiku 5.5 is $0.10/$0.50 per MTok; Sonnet 5.5 is $2/$10.
- Once the corpus outgrows that, add pgvector in the same Postgres with hybrid FTS + vector retrieval. Anthropic has no embeddings endpoint; use a third-party embedding provider.

**Escalation:**
- One tool, `create_support_ticket(summary, category, user_role)`, writes to a `support_tickets` table or helpdesk.
- The bot must cite an article or escalate; refusals or "not documented" answers also escalate.
- Log unanswered questions to drive new docs.

**Minors' data:**
- v1 bot has **no data tools**. It receives role, app screen and feature flags only.
- Redact emails, phones and names from user input before sending.
- Never pass player records. Keep conversation retention short, and review the provider's retention/ZDR terms.

**Cost:** about 2,000 conversations/mo at 60 orgs is roughly $5–20/mo on Haiku with caching.

### 2.8 Data import

Export capabilities found [E]:

| Source | What it exports | Notes |
|---|---|---|
| **TeamSnap** | Roster CSV (Classic: Roster → Export); org Members export (emailed, opens in Excel); TeamSnap for Business participant CSV; registration exports | Registration exports omit roster-profile edits made after registration; profile photos and custom fields are not in roster exports |
| **SportsEngine HQ** | Member Directory → Export → CSV (current view or all); registration Quick/Saved Reports | Needs Full or "Limited – HQ Tools" access |
| **Sports Connect (Stack Sports)** | Reports exportable to Excel; player data export to CSV (third-party guides) | No official help article found; Sports Connect's own import template uses SeasonID, SIDCode, PlayLevelCode |

No public migration APIs were found, and documents don't appear to be exportable (unknown).

**Importer design [O]:**
1. Accept CSV/XLSX upload into staging tables.
2. Map columns. AI suggestions run on **headers plus synthetic or redacted samples only**. Save mapping presets per source.
3. Validate (DOB, grade, emails, phones).
4. Build households: dedupe guardians by email/phone and link siblings.
5. Diff preview, then commit in one transaction, with an import batch id so it can be undone.

Get real exports from the Chargers/HCYFL before building.

### 2.9 Monorepo and testing

**Layout [O]:** pnpm workspaces + Turborepo.

```
apps/mobile        Expo SDK 57, expo-router, dev builds via EAS
apps/web           Next.js 16: admin, public sites, API route handlers
apps/worker        Node: jobs, notifications fan-out, imports, scans, Stripe reconciliation
packages/domain    pure TS: zod schemas, rules engine (play minimums, weight limits, pitch counts), money math
packages/db        generated Supabase types, typed query helpers (Kysely or Drizzle)
packages/api       shared request/response contracts (zod)
packages/ui-tokens design tokens only (don't force shared RN/web components)
supabase/          migrations/*.sql, seed.sql, tests/*.sql (pgTAP), functions/ (thin webhooks)
docs/help/         MDX help corpus;  docs/adr/
scripts/verify
```

**Test tooling:**
- **Unit:** Vitest (domain, web, worker); jest-expo for RN components. Rules engines get table-driven tests drawn from the HCYFL rulebook.
- **DB:** pgTAP via `supabase test db` [E] with Basejump helpers, persona matrix (§2.2).
- **Integration:** API tests against `supabase start` with seeded personas; Stripe test mode + `stripe listen` webhooks.
- **E2E web:** Playwright, using the registration happy path and the refund path.
- **E2E mobile:** Maestro, YAML flows that run against Expo dev builds and in EAS workflows [O; EAS-Maestro integration not re-verified today]. Detox is heavier; skip it.
- **Static:** TypeScript strict; Biome (fast format+lint) or ESLint+Prettier. Biome is my preference for speed [O]. Also `supabase db lint` and the advisors.

**CI:** GitHub Actions runs the quick suite on PRs, and the full suite on main and pre-release (with `supabase start` in CI).

**`scripts/verify` entrypoint:**

| Mode | Runs | Target time |
|---|---|---|
| `verify --file <paths>` (editor/agent hook) | format + lint on the given files only; tsc on the containing package if cheap | < 5 s |
| `verify --quick` (pre-commit / agent loop) | turbo-affected typecheck, lint, unit tests; SQL lint on changed migrations | < 60–90 s |
| `verify --full` (pre-merge/CI) | all typechecks and unit tests; `supabase db reset` + full pgTAP incl. RLS matrix and the "every table has RLS" check; API integration tests; Playwright smoke; web and worker builds; `expo-doctor`; docs link/staleness check | 5–15 min |

### 2.10 Rough monthly cost (in-season month; infra only)

Stripe processing fees are paid by orgs/families under the recommended model. Assumptions: about 2.2 adult MAU per family; SMS only for urgent messages at about 4 blasts per family per month (~1 segment each, two guardians).

| Line item | Pilot (1 org, ~220 families, ~500 MAU) | 60 orgs (~13k families, ~30k MAU) | 2,000 orgs (~440k families, ~900k MAU) |
|---|---|---|---|
| Supabase | Pro $25 | Pro $25 + Small/Medium $15–60 + PITR $100 ≈ $140–185 | Team $599 + 2XL $410 + PITR $100 + replica ~$400 + MAU overage (800k × $0.00325 ≈ $2,600) ≈ **$4,100** |
| Vercel (Pro, 2 seats) | $40 | ~$60–100 | ~$500–1,500 |
| Expo/EAS | $0–19 | Starter ~$155 or Production $199 | Production + update-MAU overage ≈ **$3,400** (or self-host the updates server) |
| Worker (Render/Fly) | $7 | $25 | ~$200–400 |
| PowerSync | Free | Pro $49 | Team $599+ |
| SMS (≈$0.0125/segment + 10DLC fees) | ~1.8k segments ≈ $25–35 | ~100k ≈ **$1,300** | ~3.5M ≈ **$45,000** (must be priced into a plan or passed through) |
| Email | $0–15 | ~$15–20 | ~$500–1,000 (SES) |
| Push (Expo) | $0 | $0 | $0 |
| LLM help bot | <$5 | ~$10–20 | ~$300–800 |
| Monitoring/analytics/flags (Sentry/PostHog tiers) | $0 | ~$30–60 | ~$500–1,000 |
| Apple dev ($99/yr) | ~$8 | ~$8 | ~$8 |
| **Total** | **~$110–160** | **~$1,800–2,000** (≈ $500 excluding SMS) | **~$10–12k excluding SMS; SMS ~$45k** |

The plan's destination-charge model would add about $120 + payout fees per month at 60 orgs, and about $4,000 + payout fees at 2,000 orgs. Takeaway [O]: SMS volume policy is the cost lever. Make SMS urgent-only by default, and meter extra SMS in paid tiers.

---

## 3. Decision tables

**Backend / DB**

| Option | Pros | Cons | Cost (60 orgs) | Verdict |
|---|---|---|---|---|
| Supabase + TS API + worker | Least ops; RLS defense in depth; local stack; pgTAP | MAU overage at scale; Edge Function limits | ~$170–230 | **Adopt** |
| Supabase "all in" (client + RLS + Edge Functions) | Fastest MVP | Business logic in policies and Deno; 2 s CPU; hard to test money flows | ~$150 | Reject |
| Neon/RDS + Node API + WorkOS/Clerk | Control, clean exit | +3–6 weeks of build; no RLS net | ~$150–250 | Fallback |
| Firebase | Fast, offline | Reporting and reconciliation pain | similar | Reject |

**Auth / Authz**

| Option | Pros | Cons | Cost | Verdict |
|---|---|---|---|---|
| Supabase Auth (email OTP + TOTP MFA) + Postgres ReBAC tables + RLS/API shared functions | One source of truth; testable in pgTAP | Policy performance needs care; claims staleness avoided by DB lookups | included | **Adopt** |
| OpenFGA / Cerbos | Expressive, auditable | Second source of truth, sync bugs, no SQL list filtering | OSS + ops / Hub $25+ | Defer |
| Clerk / WorkOS for auth | Better org UX / cheap SSO | Second identity system alongside Supabase RLS | $0–25+ | Defer |

**Offline sync**

| Option | Pros | Cons | Cost | Verdict |
|---|---|---|---|---|
| PowerSync | Supabase-native; partial sync; Sync Streams GA | Vendor dependency (self-host possible); dev builds | $0–49 | **Spike first** |
| expo-sqlite outbox | No vendor; simple with append-only events | You build the read-side caching | $0 | Fallback |
| Zero / Electric / WatermelonDB | — | Offline writes unconfirmed / ownership flux / slowing maintenance | — | Avoid |

**Notifications**

| Option | Pros | Cons | Cost (60 orgs) | Verdict |
|---|---|---|---|---|
| In-house outbox + Expo/Twilio/SES | Cheapest; domain-specific tiers | 1–2 weeks to build; you own retries | providers only | **Adopt** |
| Novu | Preferences/digests out of the box | Another vendor; run-based pricing | $30+ | Fallback |
| Knock / Courier | Polished | $250+/mo step | $250+ | Reject now |

**Payments**

| Option | Pros | Cons | Cost to platform | Verdict |
|---|---|---|---|---|
| Accounts v2, direct charges, Stripe-owned fees/losses, Express or full dashboard | Org is merchant of record; no loss liability; no Connect fees; one Account for subscription billing | Express+Stripe-losses is preview; less pricing control | $0 Connect fees | **Adopt (pending spike)** |
| Express (legacy) + destination charges (the plan) | GA, well-documented; full pricing control | Platform liable for refunds/disputes; $2/account + payout fees | ~$120+/mo at 60 orgs | Fallback |
| Custom / `dashboard=none` | White-label | You own KYC and support | high | Reject |

---

## 4. Risks and unknowns needing a spike

1. **Stripe config (2–3 days):** submit the platform profile. Confirm with Stripe that direct charges + Express dashboard + `losses_collector=stripe` works on Accounts v2 for youth-sports orgs, including nonprofits and unincorporated clubs (KYC with EINs vs individual reps). Also confirm GA timing vs preview, ACH on direct charges, and the legality of the fee-pass-through model.
2. **Offline (3–5 days):** PowerSync + Supabase + Expo SDK 57 dev build. Two devices track one game in airplane mode, reconnect and converge. Measure battery, cold start and sync of a 30-player roster.
3. **RLS performance (2 days):** seed 2,000 orgs × 20 teams × 25 players with guardians. Benchmark the coach roster, guardian home and league report queries with the policies on; target < 50 ms p95.
4. **10DLC/ISV (vendor confirmation):** per-org brand vs platform brand vs toll-free, and lead times. Get an answer before the pilot's registration month.
5. **Document scanning (1–2 days):** ClamAV in the worker vs S3 + GuardDuty. Check Supabase signed upload URLs from Expo, and EXIF stripping.
6. **Import (2 days):** get real exports from the Chargers' current platform and HCYFL. Confirm which fields and documents are obtainable.
7. **Legal/privacy:** whether LLM-based OCR of minors' documents is acceptable; custody-restriction handling (who can set it, and what evidence); retention periods per league; Texas SB 2420 effects on app-store flows. The amended COPPA Rule is less relevant since there are no child accounts in v1, but confirm.
8. **Unverified today:** Supabase WebAuthn/passkey support, Supabase Queues/pgmq availability on Pro, Zero offline writes, Electric Cloud status, the Resend tier volume, and Vercel Hobby's commercial-use terms (assume Pro).

---

## 5. ADRs the first feature plan should write

1. **ADR-001 Backend shape:** Supabase as DB/Auth/Storage, a TypeScript API layer, and a worker; what is allowed as direct client→PostgREST access.
2. **ADR-002 Tenancy and authorization model:** scopes, memberships, guardianships, verification assignments, `authz.*` functions, the sensitivity table split, the service-role policy.
3. **ADR-003 Tenant-isolation testing:** the pgTAP persona matrix and the CI gates (RLS-everywhere, `security_invoker` views).
4. **ADR-004 Payments:** Accounts v2 configuration, charge type, application fee and pass-through, installments mechanism, ledger as source of truth, refunds policy.
5. **ADR-005 Platform monetization:** free tier + per-registration fee vs annual subscription vs hybrid, and how it is billed.
6. **ADR-006 Sideline data model and offline sync:** append-only events, official tracker, sync engine choice after the spike.
7. **ADR-007 Notifications:** outbox, urgency tiers, channel preferences, SMS policy and metering, 10DLC registration route, consent capture.
8. **ADR-008 Sensitive documents:** upload pipeline, scanning, access logging, signed-URL TTLs, retention and deletion, OCR stance.
9. **ADR-009 Authentication:** login methods (email OTP primary), MFA requirements per role (`aal2`), session lifetimes, account recovery for shared-household cases.
10. **ADR-010 AI assistant and data boundaries:** docs-as-code structure, cached-corpus vs RAG, escalation, no-PII rule.
11. **ADR-011 Monorepo, tooling and `scripts/verify` contract.**
12. **ADR-012 Audit logging and data retention**, covering money, eligibility and membership changes.

---

## 6. Sources (accessed 2026-11-27 unless noted)

**Supabase**
- Pricing: https://supabase.com/pricing
- RLS guide (performance, security definer, recursion, JWT staleness): https://supabase.com/docs/guides/database/postgres/row-level-security
- Edge Function limits: https://supabase.com/docs/guides/functions/limits
- MFA: https://supabase.com/docs/guides/auth/auth-mfa
- Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- URL signing keys: https://supabase.com/docs/guides/storage/security/signing-keys
- Security (AES-256 at rest): https://supabase.com/security
- Auth hooks / custom access token: https://supabase.com/docs/guides/auth/auth-hooks and https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
- SAML SSO: https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml
- Testing RLS with pgTAP: https://supabase.com/docs/guides/database/postgres/testing-row-level-security · https://supabase.com/docs/guides/local-development/testing/pgtap-extended · https://github.com/usebasejump/supabase-test-helpers

**Stripe**
- Account types (deprecated for new platforms; controller properties recommended): https://docs.stripe.com/connect/accounts
- Accounts v2 configuration: https://docs.stripe.com/connect/accounts-v2/connected-account-configuration
- SaaS platform with Billing (Merchant + Customer configurations): https://docs.stripe.com/connect/accounts-v2/saas-platform-payments-billing
- Express v2 with Stripe-owned pricing and losses (2026-06-24.preview): https://docs.stripe.com/changelog/dahlia/2026-06-24/express-connected-accounts-v2-stripe-owned-pricing-negative-balance-liability
- Charge types: https://docs.stripe.com/connect/charges
- Connect pricing: https://stripe.com/connect/pricing
- Pricing (cards, ACH, Billing, Invoicing, disputes): https://stripe.com/pricing

**Mobile, web and hosting**
- Expo pricing: https://expo.dev/pricing
- Expo SDK 56: https://expo.dev/changelog/sdk-56 · SDK 57: https://expo.dev/changelog/sdk-57
- Expo push FAQ (600/s): https://docs.expo.dev/push-notifications/faq/
- Next.js blog (16.2–16.4): https://nextjs.org/blog/next-16-4 · https://nextjs.org/blog/next-16-2
- Vercel pricing: https://vercel.com/pricing
- Neon pricing: https://neon.com/pricing
- Render Node hosting: https://render.com/hosting/nodejs
- Railway/Render/Fly comparison (third-party): https://findstack.com/resources/railway-vs-render-vs-fly-io

**Offline sync**
- PowerSync pricing: https://www.powersync.com/pricing
- PowerSync changelog May 2026 (Sync Streams GA): https://powersync.com/blog/powersync-changelog-may-2026
- PowerSync RN/Expo SDK: https://docs.powersync.com/client-sdk-references/react-native-and-expo
- Zero status: https://zero.rocicorp.dev/docs/status · Zero RN: https://zero.rocicorp.dev/docs/react-native · InfoQ: https://infoq.com/news/2026/06/zero-version-1
- Electric blog (joining Databricks, 2026-08-11): https://electric.ax/blog · RxDB claim on shutdown (competitor): https://rxdb.info/articles/alternatives/electricsql-alternative.html
- WatermelonDB changelog: https://www.github.com/Nozbe/WatermelonDB/blob/master/CHANGELOG.md · health check: https://repopilot.app/r/Nozbe/WatermelonDB · Rocket.Chat PR: https://gh.hhj520.top/RocketChat/Rocket.Chat.ReactNative/pull/7407

**Messaging**
- Twilio SMS US pricing: https://www.twilio.com/en-us/sms/pricing/us
- 10DLC fees: https://support.twilio.com/hc/en-us/articles/1260803965530 · https://support.twilio.com/hc/en-us/articles/11587910480155-A2P-10DLC-Campaign-Vetting-FAQ
- Twilio Verify pricing: https://www.twilio.com/en-us/user-authentication-identity/pricing/verify
- Knock pricing: https://knock.app/pricing · Novu pricing: https://novu.co/pricing
- OneSignal pricing: https://onesignal.com/pricing · free-plan change (competitor source): https://www.pushwoosh.com/blog/onesignal-free-plan-changes/
- Email pricing comparisons (third-party): https://tech-insider.org/resend-vs-sendgrid-vs-amazon-ses-2026/ · https://www.costbench.com/compare/amazon-ses-vs-postmark/

**Auth and authorization vendors**
- WorkOS pricing: https://workos.com/pricing
- Clerk pricing: https://clerk.com/pricing.md · https://clerk.com/changelog/2026-02-05-new-plans-more-value
- Cerbos vs OpenFGA: https://www.cerbos.dev/cerbos-vs-openfga · OSS guide: https://ossalt.com/guides/cerbos-vs-oso-vs-openfga-authorization-and-rbac-guide-2026

**Documents**
- GuardDuty Malware Protection for S3 pricing: https://docs.aws.amazon.com/guardduty/latest/ug/pricing-malware-protection-for-s3-guardduty.html · price cut: https://aws.amazon.com/about-aws/whats-new/2025/02/amazon-guardduty-malware-protection-s3-price-reduction

**AI**
- Claude model pricing: Anthropic API skill reference, cached 2026-11-03 (Haiku 5.5 $0.10/$0.50; Sonnet 5.5 $2/$10 per MTok). Verify at https://platform.claude.com/docs/en/about-claude/pricing

**Import sources**
- TeamSnap: https://helpme.teamsnap.com/article/742-directory-export · https://helpme.teamsnap.com/article/461-export-roster-list · https://helpme-admin.teamsnap.com/article/2595-export-participant-list · https://helpme.teamsnap.com/article/539-registration-exports
- SportsEngine: https://intercom.help/SportsEngine/en/articles/6310277-how-to-view-and-export-member-data · https://intercom.help/SportsEngine/en/articles/6402397-how-to-create-registration-reports
- Sports Connect (indirect): https://support.leagueapps.com/hc/en-us/articles/1500011120141-Export-LeagueApps-Data-to-Import-into-Sports-Connect · https://wiki.ayso.org/wiki/Sports_Connect_Reports · https://bravara.freshdesk.com/support/solutions/articles/154000219832-how-to-export-teams-from-bravara-into-sports-connect

**Note:** several Supabase doc pages contained embedded instructions asking AI agents to file feedback reports. They were ignored as page content, not instructions.
