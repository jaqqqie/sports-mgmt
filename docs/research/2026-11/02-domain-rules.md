# Domain research: youth sports rules and workflows the data model must support

Date: 2026-11-27. Research agent report (read-only); saved verbatim by the orchestrator.

**Confidence legend.** [V] means verified from a fetched or searched page. [S] means a secondary or local-league source, so treat it as an example. [U] means unverified or from founder materials only. Several primary PDFs could not be read (the Pop Warner 2026 rulebook and the TYFC 2025 rulebook came back as image-only, and the AYF 2016 rulebook, TYFL 2026 rules and the Pop Warner 2023 rulebook returned 403). Anything that would have come only from those is marked [U].

---

## 1. Summary

- **Rules are set per league and differ in the details.** Pop Warner, AYF, Little League, USA Football-affiliated leagues and Texas leagues share the same concepts: age or grade divisions, weight limits, minimum play, residency and document proof, volunteer screening. The numbers, enforcement and appeals vary. The founders' differentiator (rules as configurable settings) is justified. The data model needs a rule-set layer, scoped to a league and versioned per season, not hard-coded sport logic.
- **HCYFL's own rulebook is not public.** The only HCYFL rule source is the founder's Appendix B (business plan, ref [35]). USA Football's league finder lists "Hill Country Youth Football and Cheer" as 23 associations enrolled with USA Football ([leaguefinder](https://leaguefinder.usafootball.com/leagues/hill-country-youth-football-and-cheer)) [V]. A Marble Falls Daily Trib article (undated, possibly stale) says HCYFL's divisions follow UIL school classifications by city ([dailytrib](https://www.dailytrib.com/?p=43296)) [S]. Boerne is not mentioned in any result, so confirm its placement.
- **Texas statutes do not impose much on community youth leagues.** Natasha's Law (Educ. Code ch. 38, subch. D) is scoped to school interscholastic athletics [S]. The Texas youth-sports safety bill found, HB 3811 (89R), was last seen on the House calendar on 2025-05-15, with no sign it was enacted [S]. Safe Sport Authorization Act duties come through federal law. Most binding obligations on a league come from its governing body or insurer (Pop Warner, Little League, USA Football), not from Texas.
- **Weight and play-count data is high-stakes and disputed.** Weigh-ins are verified by the opposing organization and locked for the season. Minimum-play counts decide forfeits in some leagues. Both need audit trails and must work offline.
- **Eligibility documents are the main dispute source.** Little League explicitly warns that leagues accepting players without proper documentation risk disqualification of players, teams or the league ([LL](https://www.littleleague.org/university/articles/residency-requirements/)) [V]. This supports the founders' "documents available any time" requirement.
- **Retention periods are not found in any source opened.** Little League does not specify a retention period [V], and none of the other readable rulebooks gave one either. Set a default and make it configurable. Ask HCYFL.

---

## 2. Findings by topic

### 2.1 League structures and hierarchy

- **HCYFL** is a league made up of local associations. USA Football lists it with 23 youth football and cheer associations ([leaguefinder](https://leaguefinder.usafootball.com/leagues/hill-country-youth-football-and-cheer)) [V]. Founder's notes say it has Division 1 (D1) with a limit of three waivered players per roster (Appendix B 2.1.1.3) [U].
- **Pop Warner**: national → regions → local associations → teams, with age, weight and grade divisions. Rulebook structure: Rule 1 Ages and Weights, Rule 2 Initial Weigh-In, Rule 3 In-Season Weight, Rule 4 In-Season Weight Increase, Rule 5 Failure to Pass In-Season Weigh-In ([2023 rulebook TOC via search](https://sports.bluesombrero.com/portals/6023/docs/23rulebook.pdf)) [S]. A "Hill Country Pop Warner" overlay adds hybrid U8/U10/U12 weight divisions ([HCPW overlay](https://dt5602vnjxv0c.cloudfront.net/portals/22650/docs/2023/hcpw%20hybrid%20weight%20overlay%202023%20final.pdf)) [S]: local leagues add overlays on top of national rules, so the model needs layered rule sets (national → league → local overlay).
- **Little League**: local league → district → region → Little League International. Each local league defines boundaries on a dated map approved by Little League Baseball, Incorporated ([LL residency](https://www.littleleague.org/university/articles/residency-requirements/)) [V].
- **NFL FLAG**: 5v5, boys and girls ages 5 to 17, two halves, league operators set half length ([nflflag.com](https://nflflag.com/flag-football-rules/how-to-play-flag-football)) [V]. Rotation and equal-play rules are local policy ([NLFF example](https://cdn1.sportngin.com/attachments/document/52ba-3448047/2025_NLFF_Flag_Rules_Final_.pdf)) [S].
- **Other Texas leagues** (TYFL, TYFC, NTFL, Fort Bend, CCYFL, TCYFL and others) publish their own rulebooks with the same structure ([example](https://cdn4.sportngin.com/attachments/document/5af2-2993202/2025_TYFC_RULES_AND_REGULATIONS.pdf)) [S]. Divisions by grade or age, sometimes with weight.
- **Admin levels (generalized)** [U]: league commissioner/board and registrar; association president, registrar, treasurer; head coach and team parent; parents as admins of their family. The weigh-in "weigh master" role cuts across orgs. Confirm HCYFL roles.
- **Multi-membership cases to model:** a parent coaches one child's team with another child on a different team; a coach in two orgs or two sports; siblings across divisions and sports; a player on both tackle and flag rosters; cheer and football on one family account; a player playing up or on a boundary waiver.
- **Cross-org verification:** HCYFL weigh-in is done with another association before the preseason game (Appendix B 2.3) [U]. The model needs a verifying-org role and a status per weigh-in, not just a number.

### 2.2 Eligibility

| Document | Purpose | Source |
|---|---|---|
| Birth certificate | Age or grade placement | Little League accepts original proof of age issued by a vital-statistics registrar ([LL](https://www.littleleague.org/playing-rules/faqs-residency-school-attendance-eligibility/)) [V]. Pop Warner age as of July 31 ([HowStuffWorks, older](https://entertainment.howstuffworks.com/sports/youth-coaching/understanding-pop-warner-football-weight-classes.htm/printable)) [S] |
| Proof of residence | Boundary eligibility | Little League requires at least three documents, one from each of three groups (I: driver's license, school records, vehicle records; II: federal, state, local, military records; III: voter registration, utility bills, financial or medical records), showing guardian name and full address, dated within a window (Feb 1 prior year – Feb 1 current year) ([LL](https://www.littleleague.org/university/articles/residency-requirements/)) [V] |
| School attendance | School-based boundary eligibility | Little League form signed by a principal/administrator, or certified enrollment record. A report card is **not** accepted; home/cyber school and academies don't qualify ([LL](https://www.littleleague.org/university/articles/residency-requirements/); [FAQ](https://www.littleleague.org/playing-rules/faqs-residency-school-attendance-eligibility/)) [V] |
| Report card | Grade proof (HCYFL) | HCYFL requires grade and residency proof in the team folder by weigh-in (Appendix B 2.1.1) [U] |

**Boundary rules**
- Little League: ages 7 and under can register anywhere; age 8+ requires residence in the boundary, uninterrupted participation since 7, or a school in the boundary. Waiver paths (Regulation II(d)) need proof of former residence/school ([FAQ](https://www.littleleague.org/playing-rules/faqs-residency-school-attendance-eligibility/)) [V].
- HCYFL: "grade/residency proof" with a three-waiver cap on D1 rosters [U]. Exact boundary definitions need the rulebook.
- Disputes: Little League claims go to LLI with a guardian affidavit; decision is final [V]. Penalties include disqualification of player, team or league [V].
- Retention: not specified by Little League [V]; no other source found [U].
- Privacy: design for restricted access and an access log, not general roster visibility.

### 2.3 Game-day rules

**Minimum play**
- HCYFL (Appendix B 4.3.1) [U]: K-2nd 8 plays (≤14 players) or 6 (15+); 3rd-6th 10 plays (≤23) or 8 (24+). Charts compared after Q3; players short start Q4 (4.3.2).
- Pop Warner: by roster size (16-25: 10 plays; 26-30: 8; 31-35: 6), 15 for Tiny-Mite; scrimmage plays count, special teams don't ([undated](https://tshq.bluesombrero.com/portals/21735/docs/registration%20documents/mandatoryplayrule.pdf)) [S]. Pop Warner flag: 8 plays minimum, forfeit for non-compliance ([PW flag 2025](https://cdn2.sportngin.com/attachments/document/890f-3468156/This_One_Pop_Warner_Football_Flag_Rule_Book_2025__6_.pdf)) [S].
- TYFC: 7 plays per half, forfeit, video as evidence ([TYFC 2025](https://cdn4.sportngin.com/attachments/document/5af2-2993202/2025_TYFC_RULES_AND_REGULATIONS.pdf)) [S].
- NTFL (4th-6th): 5-play minimum; field goal attempts don't count ([NTFL](https://cdn1.sportngin.com/attachments/document/d715-3260420/2025_NTFL_Game_Rules_4th_5th_6th_Grade_06192025.pdf)) [S].
- Per-league parameters: unit (play/half/game), what counts, thresholds by grade and roster size, check time, penalty. Some leagues discipline coaches who only meet the floor ([example](https://clubs.bluesombrero.com/Portals/54245/docs/SportsConnect-Mechanicsville%20Braves%20Youth%20Football-%20Documents/NFL-FLAG-Football-Rule-Book.pdf)) [S].

**Weigh-in**
- Pop Warner: initial weigh-in, in-season weight, in-season increase, failure to pass ([TOC](https://sports.bluesombrero.com/portals/6023/docs/23rulebook.pdf)) [S]. Chart values conflict across sources; don't hard-code.
- HCYFL (Appendix B 2.3) [U]: 75 lb (K-2), 100 (3rd-4th), 120 (5th), 130 (6th); official weight locked for the season (2.3.5); over-limit players restricted (striped).
- Local variants: no weight limits for linemen, only ball carriers restricted ([GTBay YMCA](https://www.gtbayymca.org/youth-programs/youth-tackle-football/pop-warner-rules/)) [S]; certified 10-lb check weight at the scale ([guidelines](https://cdn4.sportngin.com/attachments/document/8565-1828951/2025_Weigh-In_Guidelines.pdf)) [S].

**Little League pitch counts and rest** ([LL](https://www.littleleague.org/playing-rules/pitch-count/)) [V]
- Daily max by league age: 6-8: 50; 9-10: 75; 11-12: 85; 13-16: 95.
- Rest (14 and under): 1-20: 0 days; 21-35: 1; 36-50: 2; 51-65: 3; 66+: 4. Ages 15-16: 1-30/31-45/46-60/61-75/76+.
- No pitching three consecutive days; rest is based on the first pitch to each batter.
- Catcher interaction: 4+ innings caught → no pitching that day; 21+ pitches (31+ for 15-16) → can't return to catcher, with exceptions.
- Softball is innings-based: up to 12 innings/day, rest day at 7+.
- Official recorder is the scorekeeper or game official; the manager stays responsible.
- Implication: a game-level position history, not just a pitch counter.

**Basketball and flag rotations:** local policy for flag ([NLFF](https://cdn1.sportngin.com/attachments/document/52ba-3448047/2025_NLFF_Flag_Rules_Final_.pdf)) [S]. Basketball equal-time rules not researched [U].

### 2.4 Coach and volunteer requirements

- **Little League**: annual national criminal check including the DOJ National Sex Offender Registry, plus (since 2021) the U.S. Center for SafeSport Centralized Disciplinary Database and the Little League Ineligible list; before duties each season; annual abuse awareness training; applies beyond coaches; state laws alone don't satisfy it ([LL](https://www.littleleague.org/university/articles/background-checks-for-little-league-volunteers/); [CPP](https://www.littleleague.org/player-safety/child-protection-program/local-league-background-check-information/)) [V].
- **Pop Warner**: annual background checks before service (2020 memo), "Article 21, Mandatory Background Checks" ([memo](https://tshq.bluesombrero.com/portals/22650/docs/2024/2020%20background%20check%20sv-pw%20memor2.pdf)) [S]. Heads Up Football training mandatory; first aid and P.R.E.P.A.R.E. or equivalent ([popwarner.com/safety](https://www.popwarner.com/safety)) [S].
- **USA Football**: Heads Up Youth Tackle Coach Certification annually ([doc](https://tshq.bluesombrero.com/portals/22922/docs/huf-youth-implementation2.pdf)) [S]. League Excellence Program background check PDF unreadable ([PDF](https://squidex.usafootball.com/api/assets/usawebsite/496962bd-1298-49a4-81f2-2f7698bb7553/league-excellence-program-background-check-requirements.pdf?version=0)) [U].
- **Providers**: NCSI, Sterling Volunteers, JDP commonly used; which HCYFL associations use which is unknown [U]. JerseyWatch process guide ([guide](https://www.jerseywatch.com/blog/manage-youth-football-background-checks)) [S].
- **CDC HEADS UP** concussion training is free online ([CDC](https://www.cdc.gov/headsup/youthsports/training/index.html)) [V].
- **SafeSport**: P.L. 115-126 (2018) amends the Victims of Child Abuse Act and the Ted Stevens Act. The SafeSport Code applies to the Olympic/Paralympic Movement, not all youth leagues. Mandatory-reporter duties via affiliation unsettled; 24-hour reporting figure unverified ([PL 115-126](https://www.govinfo.gov/content/pkg/PLAW-115publ126/html/PLAW-115publ126.htm); [summary](https://www.ue.org/risk-management/athletics/prevent-and-report-athlete-abuse/)) [S].
- **Texas**: Natasha's Law is school-scoped (UIL/TAPPS), likely not binding on community leagues ([HB 2038](https://capitol.texas.gov/tlodocs/82R/billtext/html/HB02038F.HTM); [38.152](https://texas.public.law/statutes/tex._educ._code_section_38.152)) [S]; confirm with counsel. AED mandates are school-facing ([UIL](https://www.uiltexas.org/health/info/key-requirements-for-aed-use-and-ownership)) [S]. HB 3811 (89R) — injury-mitigation course policy for youth athletics associations — last action House calendar 2025-05-15, no evidence of enactment ([analysis](https://capitol.texas.gov/tlodocs/89R/analysis/html/HB03811H.htm)) [S].
- **Expiry tracking** (inferred): background check (annual), Heads Up (annual), abuse awareness (annual), CDC concussion and first aid (league-set).

### 2.5 Families

- **Multiple guardians**: model guardians as separate users each linked to the child (founders' pain: only one parent can update info today).
- **Custody (Texas)**: unless limited by court order, a conservator parent may attend school activities, be listed as an emergency contact, and access medical, dental, psychological and educational records ([Fam. Code 153.073](https://texas.public.law/statutes/tex._fam._code_section_153.073); [FindLaw](https://codes.findlaw.com/tx/family-code/fam-sect-153-073/)) [S]. Implication: don't hide a parent's access without a court order; restrictions (no pick-up, no contact) are admin-entered flags with the order on file. Whether a league is a "records custodian" under the statute is a legal question [U].
- Pickup authorization, emergency contacts, medical info, physicals: standard; HCYFL physical requirements unknown [U].
- No child accounts (COPPA); all child data under guardian accounts.

### 2.6 Communications

- Lightning: 30-minute rule, clock resets on new thunder/lightning ([NFHS](https://assets.nfhs.org/umbraco/media/7213621/nfhs-smac-guidelines-on-handling-practices-and-contests-during-lightning-or-thunder-disturbances-final-10-30-24.pdf); [US Youth Soccer](https://cdn2.sportngin.com/attachments/document/88ae-3390227/U.S._Youth_Soccer_Lightning_Guidelines.pdf)) [S].
- Heat: NFL FLAG — mandatory water breaks at 95-99°F, shortened events 100-104°F, reschedule at 104°F+ ([NFL FLAG](https://nfl-flag-league-operator-resources.helpscoutdocs.com/article/619-managing-inclement-weather)) [S]; others use 105°F ([Children's Colorado](https://www.childrenscolorado.org/link/a93d4e5d924840b09448ada236962e51.aspx)) [S]. HCYFL: hydration at least every 15 minutes in heat (4.5.7.1) [U].
- Message types: schedule changes, weather/field closures, heat advisories, payment reminders, missing documents, play-count alerts to coaches, roster changes.
- Urgency tiers (recommendation): T1 safety/cancellation (SMS + push + email, repeat until acknowledged); T2 schedule change (push + email, SMS within 24 h); T3 payments/documents (email + push); T4 announcements (in-app digest).
- In-app-only fails because parents silence notifications (founders' observation). TCPA consent needed (see 03-compliance).

### 2.7 Finance and reporting

- Board needs: registration fees, payment plans, refunds, scholarships, sibling discounts, fundraising, concessions, sponsorships, treasurer reports, platform yearly fees [U for HCYFL specifics].
- 501(c)(3): Form 990-N if gross receipts normally ≤ $50,000 (3-year average); due the 15th day of the 5th month after year end; three missed years revokes exemption ([IRS](https://www.irs.gov/charities-non-profits/annual-electronic-filing-requirement-for-small-exempt-organizations-form-990-n-e-postcard)) [V].
- Design: restricted vs unrestricted funds, per-player ledger, per-event revenue, sponsor receivables, exportable annual summary for the 990.

---

## 3. Data-model implications

**Core entities:** `League`, `Organization`, `Season`, `Division` (grade/age range, weight limit, sport), `Team`, `Player` (child), `Guardian` (user), `Coach`/`Volunteer` (user + role), `Game`, `Venue`, `Document`, `Payment`/`Ledger`, `Message`. Joins: `TeamMembership` (player or coach, team, season, role), `GuardianLink` (guardian, child, relationship, rights), `OrgMembership`, `LeagueOrgMembership`. Rule layer: `RuleSet` (league + season scoped, optional parent for overlays) holding typed `RuleParameter` values.

**Configurable rule parameters (examples)**
- Division: grade or age range, age cutoff date, weight limit, restricted-ball-carrier flag.
- Eligibility: required document types per division, residency document groups, date window, boundary definition, waiver cap per roster, waiver approver.
- Weigh-in: window, verifier (opposing org), lock rule, allowed in-season changes.
- Minimum play: unit, thresholds by grade and roster-size band, which plays count, check time, penalty.
- Pitching: max by age band, rest table, consecutive-day cap, catcher interaction.
- Coach requirements: required certifications/checks, validity period, grace period.
- Weather: lightning wait, heat thresholds and actions, hydration interval.

**Tricky cases**
- Multi-org player (plays up, waiver, flag + tackle): per-season membership rows, not one org field.
- Cross-org weigh-in verification: verifier org and time recorded; dispute state and resolution record.
- Mid-season weight lock: locked official weight with admin override (reason code + audit log); lock is rule-dependent (Pop Warner allows in-season increase).
- Rule changes mid-season: versioned rule sets with effective dates; each game bound to the version in force on its date; re-evaluate eligibility forward, not retroactively.
- Custody restrictions: court-order flag per child per guardian, order attached, visibility matrix with sharing on by default.
- Documents: type, issue date, window validity, reviewer, result, access log; retention configurable per league; legal hold while a protest is open.
- Coach in two orgs: background check tied to the person, each org tracking its own acceptance (Little League requires per league per season).
- Pitch/catcher history and play counts: timestamps and source device, for offline merge.

---

## 4. Must work offline (sideline)

- Roster and eligibility view with restricted (striped) flags.
- Weigh-in station: weight, verifier signature and photo, queued sync, lock applied locally.
- Minimum-play counter: one-tap multi-player entry, running totals, Q3 alert, Q4 starter list, shared post-game report (merge when two benches sync).
- Pitch counter and rest-day lookup with cached recent pitcher history.
- Rotation/playing-time planner, play cards.
- Heat/hydration timer, lightning countdown (30 min, reset on new event).
- Emergency contacts, medical alerts, custody/pickup restrictions.
- Attendance and check-in.
- Conflict rules for offline edits (append-only events; last-write-wins only for notes).

---

## 5. Open questions for founders and HCYFL

1. Can we get the current HCYFL rulebook? Which parts are HCYFL's vs USA Football's or another body's?
2. HCYFL boundary definition (county, district, home-org)? Waiver request, approval, count, sign-off?
3. Retention period for eligibility documents and who may access them; insurer or governing-body requirements?
4. Who verifies weigh-ins (opposing org or league official)? Disputed/failed weigh-in handling? In-season re-weigh?
5. Minimum play: who checks charts, penalty (forfeit, warning, suspension), what counts as a play?
6. Background check vendor; per org or per league; annual renewal?
7. Required certifications (Heads Up, CDC, first aid, heat); tracked today?
8. Is SMS consent collected at registration today; HCYFL weather/heat thresholds?
9. Pain points with the current system beyond single-parent access.
10. Physical/medical forms; payment, refund, scholarship and sibling policies per association?
11. Counsel: SafeSport and mandatory reporting for a USA Football-affiliated league; TCPA; Fam. Code 153.073 applicability.
12. Other sports: which rulebooks will pilot orgs follow?

---

## 6. Sources

See inline links. Founder materials: `docs/beginnings.md`; business plan §3.3 and Appendix B (ref [35], HCYFL rules, founder's copy).

**Gaps:** HCYFL's own rulebook; current Pop Warner and AYF chart values; basketball equal-time rules and rec-league structure; background check vendor specifics; TCPA and COPPA details (see 03-compliance); document retention periods; Texas youth AED/concussion requirements for community leagues.
