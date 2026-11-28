# First-pass review: founder notes + business plan

- Date: 2026-11-27
- Inputs: `docs/beginnings.md` (founder notes), `docs/Sports_App_Business_Plan.docx` (draft for founder review, dated 2026-11-27)
- Companion research (same folder): `01-competitors.md`, `02-domain-rules.md`, `03-compliance.md`, `04-architecture.md`

## What the two documents say together

The business plan is far more developed than the notes: it already picks a launch market (Texas youth tackle football; the Boerne Youth Chargers as pilot, then HCYFL sold as a whole league), four sports on one core, a pricing model, a stack, a compliance checklist and a 12-month build plan. The notes are the founders' own list of pains from the platform they use today. Nearly every note maps onto the plan:

| Founder note | Where it lands in the plan | Coverage |
|---|---|---|
| Leagues, orgs, teams, players with portfolios | §3.1 "real relational data", §3.2 People/Teams, league portal | Covered; "portfolio" isn't defined (see open questions) |
| Registration, team assignment, rosters | §3.2 Registration, Teams (draft tools) | Covered |
| **Multiple parents can access and update one child; both get updates** | §3.2 "family accounts with multiple children and guardians" | Mentioned in one line. This is the founders' sharpest stated pain and deserves first-class design (custody, two households, who can edit what) |
| Eligibility document uploads (bills, birth certificate, report cards) **available any time** for disputes | §3.3 eligibility folder; §9.3 "delete eligibility documents on a published schedule" | **Tension**: notes want permanent availability, plan wants deletion on a schedule (COPPA retention). Needs a deliberate rule, e.g. keep a verification record, expire the images |
| SMS / push so silenced-app parents still get updates | §3.2 Messaging (push, SMS, email, read receipts) | Covered; urgency tiers and per-guardian preferences not specified |
| Play-count tracking, alerts for kids who haven't played | §3.3 min-play tracker, Q3 alert, App. B | Covered in depth (HCYFL rule 4.3) |
| Weigh-ins | §3.3 official weigh-in, opposing-org verification, weight lock | Covered in depth |
| Coach certifications and background checks | §3.2 People; §8.1 partner API; §10.5 FCRA, "Year 2" | Covered, but the plan defers background checks to **Year 2** and puts them in the **Pro** tier, while the notes list them as MVP |
| Team/league scheduling | §3.2 Schedules | Covered |
| Reporting, especially financials | §3.2 Admin dashboard; Pro "advanced + accounting export" | Partly; treasurer-grade reporting is a Pro/Year-2 item |
| Payments: registration, in-season charges, **org yearly payment to use the platform** | §6: free Starter plan; revenue from per-registration fee + processing markup; optional Pro/League subscriptions | **Conflict**: notes say every org pays yearly; plan says free to start. A business decision for the founders |
| Good docs so an AI assistant can handle easy issues and escalate | §3.2 AI assistant; §8.1 tier-1 support automation | Covered; docs-as-product needs to start with the first feature, not later |
| Reference systems: Sports Connect, SportsEngine | §5.2 competitors | SportsEngine covered; **Sports Connect (Stack Sports) is missing from the competitor table**, though it's the founders' current platform and the migration offer names it |

## Observations

1. **The plan is the better product brief; the notes are the better pain list.** Before the constitution, fold both into one `docs/product-brief.md` (as player-evals did) so every spec has one source. The plan's investor/legal/financial sections don't belong in it; link them.
2. **MVP scope is wider in the notes than in the plan's Month 1–3 build.** The plan's 3-month MVP is registration + payments + parent app + rosters/schedules/messaging + tackle module. The notes' MVP also includes background checks, financial reporting, and org subscriptions. With one part-time founder, the plan's order looks right; the notes' extras should be sequenced, not dropped.
3. **Decisions the plan already makes that our framework says belong in ADRs:** the stack (Expo + Next.js + Supabase + Stripe Connect + Twilio), adult-only accounts in v1, "rules as settings, not code", fee pass-through by default. The research (04) checks the stack; each choice should still be ratified in the first feature's plan.
4. **Natural constitution candidates already present in the plan:** privacy by design (adult-held accounts, data minimization, no children's data in LLM prompts); tenant isolation (row-level security on every table); audit logs on money and eligibility changes; never store card data; league rules as configurable settings; weight locked after the official weigh-in. The compliance research (03) is asked to propose the rest.
5. **Dates to keep in mind:** the plan targets the MVP in TestFlight by Feb 2027 and Chargers Fall 2027 registration by ~May 2027. Football registration opens in spring, so the first real deadline is roughly 5–6 months away.
6. **Claims to verify** (assigned to 01): the SportsEngine/PlayMetrics acquisition (May 2026), TeamSnap ONE pricing, every competitor fee in §6.3. Several market-size figures are marked "to re-verify" in the plan itself (Babe Ruth 11,000+, US Youth Soccer 10,000).
7. **Plan housekeeping:** it references files outside this repo (`/workspace/bizplan/mockups/`, `/workspace/nda/...`). The mockup images are embedded in the .docx; extract them into `docs/` if we want them in design work.

## Open questions for the founders (beyond the plan's §16)

1. What is a player "portfolio": a history across seasons and sports (teams, positions, stats, weigh-ins, documents), something parents share with coaches, or both?
2. Org yearly subscription vs free Starter: which model?
3. Document retention: how long must eligibility documents stay retrievable after a season, and is a verified record ("birth certificate checked by X on date Y") enough after the image is deleted?
4. Multiple guardians: should every guardian be able to edit, or does one hold primary authority? How should custody restrictions (a guardian who must not see an address, or must not pick up) be handled?
5. Background checks and certifications: MVP (notes) or Year 2 (plan)? Does HCYFL or the Chargers require a specific provider today?
6. Which current Sports Connect exports can the Chargers get us (players, families, history), for the importer and as realistic test fixtures?
7. Is cheer in v1 (plan §16 Q6)?
