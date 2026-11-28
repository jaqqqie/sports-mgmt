# Competitor Teardown: Where Existing Platforms Fall Short for Volunteer-Run Youth Leagues

Research date: 2026-11-27. Read-only desk research; no files written.

**Caveats up front**
- Reddit could not be accessed. The fetch tool blocked it and the search tool refused the domain. There is no Reddit evidence in this report. Treat the Reddit sweep as an open task for someone with direct access.
- Capterra, G2 and Software Advice returned 403 on direct fetch. Review evidence there comes from search snippets or from aggregators that mirror App Store reviews (JustUseApp, Trustpilot).
- Many comparison pages are written by competitors (Jersey Watch, TeamLinkt, SportNinja, FieldSlate, Volunteer Tracker, TeamSnap). They are marked [vendor-biased] below.
- Estimates and unverified items are marked **[UNVERIFIED]** or **[ESTIMATE]**.

---

## 1. Summary

The most important finding is that the market has consolidated, and the plan does not reflect it. In June 2025 Stack Sports (parent of Sports Connect, the founders' current system) combined with PlayMetrics under Genstar Capital ([BusinessWire](https://www.businesswire.com/news/home/20250611023323/en), [PlayMetrics/Sports Connect page](https://home.playmetrics.com/playmetrics-sportsconnect)). On May 1, 2026 PlayMetrics also acquired SportsEngine from Versant ([YSBR](https://youthsportsbusinessreport.com/playmetrics-acquires-sportsengine-from-versant-in-youth-sports-software-consolidation/)). One owner now holds both platforms the founders cite as their reference point. PlayMetrics was named Pop Warner's official technology provider on June 30, 2026, with registration, roster validation, scheduling, game-day management and an app ([YSBR](https://youthsportsbusinessreport.com/pop-warner-names-playmetrics-official-technology-provider-to-unify-national-league-operations/)). Third-party sources say Sports Connect will be retired around 2027. I found no official sunset notice, and Little League's migration appears to have been delayed, so treat the date as unconfirmed. Large customers face migration pressure and product-overlap uncertainty. Independent youth-football leagues like HCYFL are underserved by that story.

The founders' pains are real and visible in public reviews, mostly for SportsEngine. These are one primary guardian per child, flaky push and email delivery, and chat that lives inside the app. Evidence for the other pains is thinner:
- Document retrieval has only an indirect complaint (TeamSnap waivers).
- Coach background checks are well covered by competitors who market them, so they are not a unique gap.
- Financial reporting complaints exist but are mild.
- Paper play counting is addressed only by tiny single-developer iOS apps. The two I checked have 8 and 42 ratings.
- I found no mainstream platform that documents a youth-football weigh-in or minimum-play feature. Jersey Watch's football page and comparison pages do not mention either ([Jersey Watch](https://www.jerseywatch.com/blog/best-football-team-management-apps), [JW vs Sports Connect](https://www.jerseywatch.com/compare/jersey-watch-vs-sports-connect)). This is **[UNVERIFIED]** as a negative: vendors may have undocumented features, so confirm in demos.

The plan's pricing table has errors. SportsEngine's published fee is not 3.75% + $1.75, and the plan's TeamLinkt fee does not match what I could find (details in section 4).

---

## 2. Competitor table

| Platform (owner) | Target | Pricing (as found; date) | Strengths | Top limitations |
|---|---|---|---|---|
| **SportsEngine HQ + SportsEngine app** (PlayMetrics, since May 1, 2026; previously Versant/NBC) | Clubs, leagues, associations, national governing bodies | HQ Premium $69/mo or $749/yr; 3.25% + $2.00 processing per transaction (per installment for the flat part); $300 renewal fee if under $1,000 processed; 1-year contract after a 90-day trial; page undated. Source: [SE HQ page](https://discover.sportsengineplay.com/solutions/hq-now/). Fee mechanics, with negotiated rates: [SE help](https://intercom.help/SportsEngine/en/articles/6310814-what-are-processing-fees-and-how-do-they-work). Background screening is an add-on. TeamLinkt's page claims subscriptions start at $1,299/yr [vendor-biased] ([TeamLinkt](https://teamlinkt.com/blog/best-sportsengine-alternatives-in-2026)). | Broadest feature set (website, registration, invoicing, league management, TeamCenter chat). Has a "Proof of Birth" upload field. Capterra 4.2 (198 reviews) per [search snippet](https://www.capterra.com/p/134125/SportsEngine/reviews). | One primary account per player; second parent gets partial access. Notification and chat delivery complaints. Slow and buggy app. Roadmap uncertainty under PlayMetrics. Fees are per installment. |
| **Sports Connect** (Stack Sports, now "a PlayMetrics Company"; ex-Blue Sombrero, which Dick's sold to Stack in 2019) | Little League, Pop Warner (historically), AYSO and other volunteer leagues | $3 per-transaction service fee (paid by the registering family); league pays card processing at an unstated rate; "Pro" package at $0 monthly for existing partners. The page is undated and tied to the Stack Sports acquisition, so it is probably **2019-2020**, not current ([Sports Connect FAQ](https://sportsconnect.com/pricing-faq/)). Jersey Watch repeats the $3 fee on an Oct 27, 2026 page [vendor-biased] ([JW vs SC](https://www.jerseywatch.com/compare/jersey-watch-vs-sports-connect)). No current rate card found. | Entrenched in volunteer leagues. Capterra 4.6 (217 reviews), customer service 4.5, per [search snippet](https://www.capterra.com/p/121500/Sports-Connect/reviews/). JDP background-check integration exists ([FieldSlate](https://www.thefieldslate.com/blog/sports-connect-alternatives-little-league) [vendor-biased]). | Sunset/migration uncertainty. Complaints about advanced features, board access to data, out-of-date volunteer info, refunds (the $3 fee is kept on refunds), and manual finance entry. Does not require any new-vendor tie-in for the founders to know the product is aging. See section 3 for details. |
| **TeamSnap / TeamSnap ONE** (Waud Capital) | Teams (free tier), then clubs and leagues; 19,000+ orgs and 30M users claimed | ONE is quote-only; no 2026 dollar figure published. Sources: [TeamSnap](https://teamsnap.com/pricing), [softwares.com via search](https://www.softwares.com/software/teamsnap/pricing). A "$599/yr floor" appears only in the plan (cites a third party) **[UNVERIFIED]**. | Best-known parent app. ONE announced Nov 18, 2025 ([TeamSnap](https://www.teamsnap.com/blog/announcements/teamsnap-unveils-teamsnap-one-next-generation-platform-future-youth-sports-technology)). Capterra 4.2 (157 reviews), support 3.8. | Recent Trustpilot complaints about ONE: no desktop scheduling for coaches, no invoicing, no auto-rostering, slow email-only support ([Trustpilot](https://ch.trustpilot.com/review/teamsnap.com)). Generic across sports. Most reviews are single-team users. |
| **LeagueApps** | Clubs, camps, tournaments | Percentage of payments plus one-time setup fee, no subscription; neither amount published ([JW pricing page](https://www.jerseywatch.com/compare/youth-sports-software-pricing), checked Oct 27, 2026 [vendor-biased]). A LeagueApps blog says merchant-broker rates may be as low as 2% + $0.20 ([LeagueApps](https://leagueapps.com/blog/merchant-account-payment-gateways/)). | Strong for clubs and paid programs. | Opaque pricing; setup fee; not sized for volunteer leagues **[ESTIMATE, from positioning only]**. |
| **PlayMetrics** (Genstar; merged with Stack Sports Jun 2025) | Soccer clubs, now Pop Warner, PONY, AYSO, SAY Soccer, Sports Connect and SportsEngine customers | Quote-based; no published price. G2 and Software Advice show none ([search summary](https://www.softwareadvice.com/club-management/playmetrics-profile)). | Now the consolidation winner with governing-body contracts. Pop Warner scope covers roster validation and game-day management. | Migration risk and unconfirmed timelines. Background-screening tracking listed as "coming soon" per FieldSlate [vendor-biased]. Pricing opacity. I found no evidence of weigh-in or minimum-play features (**[UNVERIFIED]**). |
| **TeamLinkt** | Leagues and associations; 3,500+ orgs (vendor claim; [GetApp](https://www.getapp.co.uk/compare/120347/2049660/jersey-watch/vs/teamlinkt)) | Core $0. Add-ons billed annually: Operations $425, Revenue $425, Full Platform $795. Processing "varies by volume," not published on the pricing page ([TeamLinkt pricing](https://teamlinkt.com/pricing)). Its blog says "as low as 2.70% + $0.30" [vendor-biased] ([TeamLinkt blog](https://teamlinkt.com/blog/best-sportsengine-alternatives-in-2026)). | Free core, background checks via Certn partnership ([TeamLinkt](https://teamlinkt.com/?p=28505)). Capterra 4.7 claimed. | Lists Football as a sport but no football-specific features on the pricing page. Ad-supported on free tier per Jersey Watch [vendor-biased]. |
| **Jersey Watch** | Volunteer-run youth leagues | $19 first month, then $348/yr; 3.5% + $1 processing, can be passed to families ([JW pricing](https://www.jerseywatch.com/pricing), Oct 27, 2026 per [JW pricing comparison](https://www.jerseywatch.com/compare/youth-sports-software-pricing)). | Transparent pricing. Background checks via Yardstik, from about $10 per check ([JW blog](https://www.jerseywatch.com/blog/manage-youth-football-background-checks)). | No football minimum-play or weigh-in feature documented. Document upload and multi-guardian support not mentioned on its comparison page. The "2,800+ orgs" figure could not be verified. |
| **GameChanger** (Dick's Sporting Goods) | Teams and fans, baseball/softball first; football offering | Free for coaches and teams; paid fan plans (e.g., Plus $9.99/mo, $39.99/yr on the App Store; sources differ) ([GC pricing](https://gc.com:443/pricing), [PricingSaaS](https://pricingsaas.com/companies/gamechanger)). Official Little League scorekeeping and pitch-count partner ([Little League](https://www.littleleague.org/partnerships/technology/)). | Scoring, streaming, pitch counts. Approaching $150M in sales, per DKS investor materials (not audited segment) ([YSBR](https://youthsportsbusinessreport.com/?p=17460)). | No registration, eligibility or league-rule enforcement. Football page shows no play-count or minimum-play feature. |
| **Hudl** | Youth football video and analytics | Contact sales; no price ([Hudl](https://www.hudl.com/solutions/youth/football)). | Video and stats. | Video, not registration or compliance. Partner/acquirer candidate, not a competitor. |
| **Platinum Play Counter** (Truk Software) | Individual coaches | Free; in-app purchases $0.99-$4.99; minimum play count setting (default 12) is a paid add-on. 4.4 from 8 ratings; last update Oct 2023 ([App Store](https://apps.apple.com/us/app/-/id1037131444)). | Does exactly one thing: youth football play counts. | No registration, league roll-up or parent alerts. Single-team. |
| **Play Counter Pro** (Pop Warner Minimum Mandatory Play Rule) | Individual coaches | Free; Pro $6.99. 4.5 from 42 ratings; updated Aug 2025. One 2023 review reports crashes and lost data ([App Store](https://apps.apple.com/us/app/id1381229355)). | Real-time sync across coach devices, exports. | Same gap: standalone, no league-level verification. |
| **USA Football Coach Planner** | Coaches | Free (full access unlocks with youth coach certification) ([App Store](https://apps.apple.com/us/app/id1496619180)) | Drills and practice plans. | Not a management platform. |

**Not found:** "Coach Halo." I found no youth-football app by that name; it may be a misspelling or an unindexed tool ([search](https://apps.apple.com/us/app/id1496619180) returned only unrelated results). Ask the founders where they saw it.

**Newer entrants:**
- **Reliever** launched Oct 6, 2026 as an "AI back office" for volunteer-run associations: banking, bookkeeping, 990/1099 compliance. It is designed to complement registration tools, not replace them. No pricing published ([press release](https://www.webull.com/news/15702552810685440)).
- **SportNinja, FieldSlate, Volunteer Tracker, mysports.io** are small vendors publishing "switch from Sports Connect" content ([SportNinja](https://www.sportninja.com/post/youth-sports-software-is-consolidating-what-should-league-operators-do-next), [FieldSlate](https://www.thefieldslate.com/blog/sports-connect-alternatives-little-league), [Volunteer Tracker](https://volunteertracker.org/little-league/sports-connect-to-playmetrics)). All are vendor-biased.
- **Ankored** and **National Sports ID** sell coach verification and credential tracking ([Ankored](https://ankored.com/), [NSID](https://www.nationalsportsid.com/?p=185596)).

---

## 3. Pain-point evidence, by the six named pains

### (a) Only one guardian can manage a child's info; the other parent gets nothing
- SportsEngine app reviews (undated, via an aggregator): only one parent usually registers and fully manages the child's account. Secondary contacts added by that parent reportedly did not receive league emails or could not RSVP. Divorced parents say they had to share one login ([JustUseApp](https://justuseapp.com/en/app/499597400/sportsengine/reviews)). One reviewer said the wrong phone number showed as primary, and editing reset it.
- Corroboration from SportsEngine's own help text (via search summary, not directly fetched): a player can be tied to only one primary account, and the primary email receives coach emails. The fix offered is to add a secondary email or link a second account ([SE page, via search](https://owatonnabasketball.sportngin.com/addemails)). **[Primary text not independently read]**
- Sports Connect: I found no documentation or reviews on second-guardian access. This is an evidence gap, not proof the problem is absent. The founders' own experience is the only data point.
- TeamSnap, TeamLinkt, Jersey Watch, PlayMetrics: no evidence found either way.
- Takeaway: this is a real, public SportsEngine complaint and a good demo moment. I could not confirm it for Sports Connect, the founders' actual system.

### (b) Communications locked in-app; silenced notifications miss updates
- SportsEngine app (undated, aggregator): push notifications for chat often do not arrive or appear only as banners; some users see messages only after opening the app; alerts appear for schedule changes users cannot find in the schedule; some users report no league or admin emails. One team reportedly stopped using the app because no parents were notified about chats ([JustUseApp](https://justuseapp.com/en/app/499597400/sportsengine/reviews), [search summary](https://apps.apple.com/ca/app/sportsengine/id499597400)).
- A Software Advice reviewer in 2026 called the SE app buggy with intrusive ads (via search summary; page itself returned 403).
- Sports Connect itself publishes email deliverability tips telling leagues that typos and spam filters cause missed messages ([Sports Connect](https://sportsconnect.com/2021/04/19/never-miss-a-message-email-text-tips/)). That is vendor acknowledgment that email is the main channel, with no SMS fallback documented.
- TeamSnap: documents blocked commissioner emails from AOL/Hotmail/Yahoo senders ([TeamSnap help](https://helpme.teamsnap.com/article/1395-recipients-not-receiving-registration-emails)). TeamSnap ONE Trustpilot reviews cite slow support and login-link failures ([Trustpilot](https://ch.trustpilot.com/review/teamsnap.com)).
- Takeaway: multichannel (SMS plus push plus email) with delivery status and an "ack required" pattern for critical alerts is a credible differentiator. I did not find SMS offered natively by these platforms, but I did not check each product's SMS add-ons. **[UNVERIFIED]**

### (c) Eligibility documents on paper or hard to retrieve
- Real leagues require birth certificate, proof of residence (a dated document within about 12 months, in a parent's name, no PO boxes), and sometimes report cards. Examples: [Roger Allen verification guidelines](https://cdn3.sportngin.com/attachments/document/b233-3541383/Roger_Allen_Baseball_Verification_Guidelines.pdf), [Little League residency/school eligibility](https://littleleague.org/downloads/residency-school-attendance-eligibility-requirements/), [Pop Warner registration packet example](https://www.gainesvillefl.gov/files/assets/public/v/1/parks-recreation-amp-cultural-affairs/documents/athletics/2024-pop-warner-registration-packet.pdf). Pop Warner ties participation to academic eligibility, and PlayMetrics names eligibility verification as a platform role ([YSBR](https://youthsportsbusinessreport.com/pop-warner-names-playmetrics-official-technology-provider-to-unify-national-league-operations/)).
- SportsEngine does have a "Proof of Birth" upload field in membership records (via search summary of a US Club Soccer guide; not directly read).
- Pain evidence: a TeamSnap Trustpilot reviewer said signed waivers could not be retrieved by administrators ([Trustpilot](https://ch.trustpilot.com/review/teamsnap.com)). Volunteer Tracker advises leagues to export uploaded documents and keep an independent compliance record before any platform move, which signals that documents do not travel between platforms ([Volunteer Tracker](https://volunteertracker.org/little-league/sports-connect-to-playmetrics) [vendor-biased]). AYSO tells regions NOT to import Sports Connect history into PlayMetrics, so families start fresh ([AYSO wiki](https://wiki.ayso.org/wiki/PlayMetrics_%E2%80%94_Do_Not_Import_Sports_Connect_Data)).
- Takeaway: the strongest evidence is migration and data-portability pain, plus the requirement itself. Searchable per-child document vault with reviewer status, expiry windows, and audit trail looks like a gap, but direct "can't find the birth certificate" complaints were thin. **[Evidence thin]**

### (d) Play counts tracked on paper
- Only standalone apps exist (Platinum Play Counter, Play Counter Pro), both tiny and single-team. Listing text calls paper tracking "a nightmare" and one parent reviewer called an app "the obvious solution" over pen and paper ([App Store](https://apps.apple.com/us/app/-/id1037131444), [Pop Warner counter](https://apps.apple.com/us/app/id1381229355)). A Jeffco rulebook example shows mandatory-play checks are a game-day compliance item ([JYFA](https://irp.cdn-website.com/df77740e/files/uploaded/JYFA_T_3.PDF)).
- None of the major platforms document a play-count feature. Hudl does play tagging for video, not compliance. Rookie Me Play (Australia) tracks minimum game time at club and league level, showing the concept exists in another market ([Rookie Me](https://www.rookieme.com/play/clubs)).
- Pop Warner's minimum is reported as 12 plays in app descriptions; I did not confirm in the official rulebook. HCYFL's actual minimum should be taken from its rules. **[UNVERIFIED]**
- Takeaway: this is the least-contested feature and a genuine whitespace, but the one real risk is that PlayMetrics's Pop Warner "game-day management" may cover it. Verify in a PlayMetrics demo.

### (e) Coach background checks and certifications
- Competitors do offer this: Jersey Watch via Yardstik from about $10 per check with a status dashboard ([JW](https://www.jerseywatch.com/blog/manage-youth-football-background-checks)); TeamLinkt via Certn; TeamSideline via Protect Youth Sports; SportsEngine as a paid add-on ([SE HQ page](https://discover.sportsengineplay.com/solutions/hq-now/)); Sports Connect via JDP for Little League. See the [search results summary](https://www.jerseywatch.com/features/youth-sports-background-checks).
- Gap evidence: Volunteer Tracker and FieldSlate say PlayMetrics lists background-screening tracking as "coming soon," and leagues should keep an independent compliance record ([FieldSlate](https://www.thefieldslate.com/blog/sports-connect-alternatives-little-league), both vendor-biased). A Capterra reviewer in Jan 2026 said volunteer information was not up to date and board members could not get the information they needed ([Capterra via search](https://www.capterra.com/p/121500/Sports-Connect/reviews/)).
- Takeaway: table stakes in the market. A differentiator only if it includes certification expiry tracking (concussion, cardiac arrest, safe sport) with alerts, plus league-level roll-up across member orgs. Requirements vary by state ([JW](https://www.jerseywatch.com/blog/manage-youth-football-background-checks)); I did not research Texas statutes.

### (f) Financial reporting
- Complaints are mild: a Sports Connect treasurer called finance info complicated, citing manual entry of supply package fees and balance transfers when athletes change teams ([GetApp via search](https://www.getapp.com/recreation-wellness-software/a/sports-connect/)). One reviewer notes the $3 service fee is retained on full refunds ([Trustpilot via search](https://ca.trustpilot.com/review/sportsconnect.com)). SportsEngine claims 50% less month-end reconciliation time (vendor claim) and restricts financial reports by permission ([SE help via search](https://intercom.help/SportsEngine/en/articles/6633175-how-to-use-receivables-report)). TeamSnap ONE reviewers report missing invoicing ([Trustpilot](https://ch.trustpilot.com/review/teamsnap.com)).
- Context: board-level trust and oversight matter. Houston coverage in March 2026 described financial-transparency concerns at a local youth league and noted families can complain to the Texas Attorney General ([Click2Houston](https://www.click2houston.com/news/local/2026/03/27/texas-youth-sports-leagues-a-world-with-little-oversight-what-families-can-do)); Little League publishes treasurer and audit guidance ([Little League](https://www.littleleague.org/university/articles/best-practices-for-your-leagues-finances/)). Reliever's launch shows the finance back office is seen as an open problem ([press release](https://www.webull.com/news/15702552810685440)).
- Takeaway: reporting is a "must not be worse" feature, and league-level roll-up of member-org finances is the gap worth probing. Registration-only reporting is not a differentiator.

**Other documented limitations**
- SportsEngine app performance: slow, frequent logouts, stale schedules, lost chat history after updates ([JustUseApp](https://justuseapp.com/en/app/499597400/sportsengine/reviews)).
- TeamSnap ONE: a club reported admin time rising from a few hours a week to about two hours a day, with no auto-rostering ([Trustpilot, Feb 2026 review](https://ch.trustpilot.com/review/teamsnap.com)). Trustpilot data is internally inconsistent in my fetch (a 1.1 TrustScore alongside a 58% five-star split), so treat the score itself as unreliable **[UNVERIFIED]**.

---

## 4. Plan claims: verified / corrected / unverifiable

| Plan claim | Status | Notes and source |
|---|---|---|
| PlayMetrics acquired SportsEngine in May 2026 | **Verified** | Closed May 1, 2026; price undisclosed ([YSBR](https://youthsportsbusinessreport.com/playmetrics-acquires-sportsengine-from-versant-in-youth-sports-software-consolidation/), [SVG](https://www.sportsvideo.org/2026/05/04/playmetrics-acquires-sportsengine-from-versant/)). |
| "Reported price ~$150M" | **Unverifiable** | Press coverage says terms were not disclosed. |
| SportsEngine "Genstar since May 2026" | **Corrected** | Genstar owns PlayMetrics, which had combined with Stack Sports in June 2025 ([BusinessWire](https://www.businesswire.com/news/home/20250611023323/en)). The plan should also list Sports Connect/Stack Sports under PlayMetrics. |
| PlayMetrics "soccer/club focus; less fit for volunteer football leagues" | **Corrected** | PlayMetrics is now Pop Warner's official technology provider (June 30, 2026), has PONY, AYSO and SAY Soccer, and owns Sports Connect ([YSBR](https://youthsportsbusinessreport.com/pop-warner-names-playmetrics-official-technology-provider-to-unify-national-league-operations/)). It is a direct threat in youth football. |
| Sports Connect: "plan barely covers it" | **Gap** | Must be added. See section 3 and the consolidation facts above. |
| SportsEngine HQ "$58/mo (annual) or $69/mo" | **Corrected** | $69/mo or $749/yr (about $62.42/mo); the $58 figure does not appear ([SE](https://discover.sportsengineplay.com/solutions/hq-now/)). It may be a partner or promotional rate: SE pages show $60/mo USA Volleyball and $600/yr Club Champions League partner pricing (via search). |
| "Technology fee 3.75% + $1.75" | **Corrected** | Published SE processing rate is 3.25% + $2.00, with the $2 applied per installment and rates negotiable per org ([SE help](https://intercom.help/SportsEngine/en/articles/6310814-what-are-processing-fees-and-how-do-they-work)). A "1% technology fee" exists only on SE Motion (gyms/studios), a different product. The plan's benchmark fee math on SE ($7.38 on $150, $20.50 on $500) should be recomputed: $150 gives $6.88 paid in full; $500 gives $18.25. These are my arithmetic. |
| TeamSnap moved to quote-based "ONE" pricing | **Verified (with nuance)** | ONE pricing is quote-only ([TeamSnap](https://teamsnap.com/pricing)); TeamSnap's blog says "flat subscription tiers" but lists no figures [vendor-biased]. Launched Nov 18, 2025 ([TeamSnap](https://www.teamsnap.com/blog/announcements/teamsnap-unveils-teamsnap-one-next-generation-platform-future-youth-sports-technology)). |
| TeamSnap "~$599/yr floor (third-party)" | **Unverifiable** | No source found. |
| TeamSnap 19,000+ orgs | **Verified (vendor claim)** | TeamSnap's own release says 19,000+ sports orgs, 30M users. |
| TeamLinkt "4.15% + $0.30" | **Unverifiable / likely outdated** | TeamLinkt's pricing page lists no rate. Its blog says "as low as 2.70% + $0.30". Confirm with a quote. |
| TeamLinkt add-ons "$425-$795/yr" | **Verified** | [TeamLinkt pricing](https://teamlinkt.com/pricing). |
| TeamLinkt 3,500+ orgs | **Verified (vendor claim)** | [GetApp](https://www.getapp.co.uk/compare/120347/2049660/jersey-watch/vs/teamlinkt). |
| Jersey Watch "$348/yr + 3.5% + $1" | **Verified** | [JW pricing](https://www.jerseywatch.com/pricing). Also $19 first month. |
| Jersey Watch 2,800+ orgs; ~$3.6M revenue | **Unverifiable** | Appears only in Jersey Watch's own blog; no independent source found. |
| GameChanger ~$150M revenue FY2025 | **Verified (approximate)** | From DKS investor commentary; "approaching/nearly $150M", not an audited segment ([YSBR](https://youthsportsbusinessreport.com/?p=17460)). |
| GameChanger official Little League pitch-count tech | **Verified** | [Little League](https://www.littleleague.org/partnerships/technology/). |
| LeagueApps "% of payment + setup fee" | **Verified (structure only)** | Amounts not published; "~$20M revenue" is **unverifiable**. |
| "Hudl... likely partner or acquirer" | **Opinion** | Hudl is video-focused ([Hudl](https://www.hudl.com/solutions/youth/football)). |
| Plan benchmark "SE complex; higher total fees" | **Partly supported** | Per-registrant plus setup fees per TeamLinkt [vendor-biased]; $300 renewal minimum is verified ([SE](https://discover.sportsengineplay.com/solutions/hq-now/)). |

**What changed after the SportsEngine acquisition?** Based on what I found: nothing announced. PlayMetrics said customers keep "the same great service" and gain access to PlayMetrics's broader technology; no migration plan or roadmap was given ([YSBR](https://youthsportsbusinessreport.com/playmetrics-acquires-sportsengine-from-versant-in-youth-sports-software-consolidation/)). Competitors predict product consolidation over 12-24 months ([TeamLinkt](https://teamlinkt.com/blog/best-sportsengine-alternatives-in-2026), [SportNinja](https://www.sportninja.com/post/youth-sports-software-is-consolidating-what-should-league-operators-do-next); both vendor-biased). Real customer-facing changes so far are on the Sports Connect side:
- Sports Connect rebranded as "A PlayMetrics Company" ([PlayMetrics](https://home.playmetrics.com/playmetrics-sportsconnect)).
- AYSO regions move to PlayMetrics, with Sports Connect lookup access through about September 2027 and no historical import ([AYSO wiki](https://wiki.ayso.org/wiki/PlayMetrics_%E2%80%94_Do_Not_Import_Sports_Connect_Data)).
- Little League's PlayMetrics onboarding slipped past June 2026 and 2027 registration stays on Sports Connect, per a vendor-biased summary of a Little League notice I could not read directly ([Volunteer Tracker](https://volunteertracker.org/little-league/sports-connect-to-playmetrics)).
- Several sites assert Sports Connect "sunsets in 2027," but AYSO reportedly removed such a notice and Jersey Watch says no platform-wide sunset has been announced ([Jersey Watch](https://www.jerseywatch.com/blog/sportsconnect-alternatives), [search results](https://mysports.io/compare/sports-connect-alternative)). **Treat the 2027 sunset as unconfirmed.** HCYFL is not Little League or AYSO, so check what its own Sports Connect rep says.

---

## 5. Table stakes vs differentiators

**Table stakes (a board will refuse to switch without these)**
1. Online registration with configurable forms, discounts, payment plans and waivers ([SE HQ](https://discover.sportsengineplay.com/solutions/hq-now/), [Sports Connect FAQ](https://sportsconnect.com/pricing-faq/)).
2. Card payments with refunds, installment plans and weekly payouts, and a fee-pass-through option ([SE help](https://intercom.help/SportsEngine/en/articles/6310814-what-are-processing-fees-and-how-do-they-work)).
3. Rosters, team assignment, division/age/weight rules, schedules and standings.
4. A parent mobile app plus email. Every competitor has one.
5. Background-check ordering and status tracking (competitors market this).
6. Financial reports a treasurer can hand to an audit committee ([Little League](https://www.littleleague.org/university/articles/best-practices-for-your-leagues-finances/)).
7. Data export and migration help. Boards are anxious about consolidation, so portability is now part of the buying decision (inference from [AYSO](https://wiki.ayso.org/wiki/PlayMetrics_%E2%80%94_Do_Not_Import_Sports_Connect_Data), [Volunteer Tracker](https://volunteertracker.org/little-league/sports-connect-to-playmetrics)).
8. Governing-body compliance for the league's affiliation (Pop Warner, AYF, USA Football). Sports Connect and PlayMetrics hold these relationships; confirm what HCYFL's affiliation requires. **[Open]**
9. Support responsiveness. Low support scores appear for TeamSnap (3.8 Capterra) and Trustpilot complaints about email-only support.

**Differentiators that plausibly move a board (judgment, partly evidence-backed)**
1. Multi-guardian household accounts where every guardian has their own login, preferences, and shared child profile (documented SE gap; not shown for others).
2. Reliable delivery: SMS plus push plus email with delivery tracking and escalation for critical changes (documented complaints; no competitor SMS evidence found).
3. Searchable per-child eligibility document vault with review status, document-age rules, and audit trail, retrievable years later.
4. Game-day compliance: minimum-play counting with live under-minimum alerts and weigh-in capture, rolled up to the league. Whitespace today apart from tiny standalone apps, but check PlayMetrics/Pop Warner.
5. League-level verification across member organizations (background checks, certifications, finances, rosters) rather than org-by-org.
6. Transparent pricing. Only Jersey Watch publishes it fully, and boards compare on it.
7. Migration concierge for Sports Connect/SportsEngine customers during PlayMetrics consolidation. Time-sensitive window.
8. Finance back-office features aimed at volunteer treasurers (board-ready statements, handoff continuity), an area Reliever has just entered.

---

## 6. Open questions

1. What does HCYFL's affiliation (Pop Warner, AYF, USA Football, independent) require, and does it mandate a specific platform? This could decide the whole launch.
2. Has HCYFL received any Sports Connect/PlayMetrics migration notice? What is the real timeline and pricing for its Sports Connect contract?
3. Which exact Sports Connect features does HCYFL use today, and what does it pay? The only public $3 fee is probably 2019-2020 and no current rate card exists.
4. Does PlayMetrics's Pop Warner configuration include minimum-play tracking and weigh-ins? Run a demo, ideally as an anonymous prospect.
5. Does Sports Connect support a second guardian? I found no documentation; the founders' experience suggests not. Test in a sandbox.
6. Reddit and App Store/Google Play reviews for Sports Connect's mobile app were not accessible. Someone should read those directly, as well as Capterra/G2/TrustRadius full pages (403 to the fetch tool).
7. Texas-specific compliance: background-check and certification requirements for youth football coaches, and Texas rules on residency/eligibility. I did not research Texas law.
8. SMS economics and compliance: 10DLC registration and consent rules for league messaging. I did not research this.
9. Verify competitor counts for Jersey Watch and TeamSnap pricing floor, and LeagueApps revenue, before using them in an investor-facing document.
10. HCYFL's actual minimum-play number and weigh-in rules (Pop Warner's 12 is from app descriptions only).

---

## 7. Sources

**Ownership, consolidation, acquisition**
- https://youthsportsbusinessreport.com/playmetrics-acquires-sportsengine-from-versant-in-youth-sports-software-consolidation/
- https://www.sportsvideo.org/2026/05/04/playmetrics-acquires-sportsengine-from-versant/
- https://www.businesswire.com/news/home/20250611023323/en
- https://home.playmetrics.com/playmetrics-sportsconnect
- https://www.sportninja.com/post/youth-sports-software-is-consolidating-what-should-league-operators-do-next [vendor-biased]
- https://youthsportsbusinessreport.com/pop-warner-names-playmetrics-official-technology-provider-to-unify-national-league-operations/
- https://www.accessnewswire.com/newsroom/en/computers-technology-and-internet/pop-warner-strengthens-its-operational-foundation-with-playmetric-1184560
- https://wiki.ayso.org/wiki/PlayMetrics_%E2%80%94_Do_Not_Import_Sports_Connect_Data
- https://volunteertracker.org/little-league/sports-connect-to-playmetrics [vendor-biased]
- https://www.thefieldslate.com/blog/sports-connect-alternatives-little-league [vendor-biased]
- https://mysports.io/compare/sports-connect-alternative [vendor-biased, search result only]
- https://www.littleleague.org/help-center/sports-connect-general-faqs/

**Pricing**
- https://discover.sportsengineplay.com/solutions/hq-now/
- https://intercom.help/SportsEngine/en/articles/6310814-what-are-processing-fees-and-how-do-they-work
- https://sportsconnect.com/pricing-faq/
- https://teamlinkt.com/pricing
- https://teamlinkt.com/blog/best-sportsengine-alternatives-in-2026 [vendor-biased]
- https://teamlinkt.com/blog/sportsconnect-alternatives-in-2026 [vendor-biased]
- https://www.jerseywatch.com/pricing
- https://www.jerseywatch.com/compare/youth-sports-software-pricing [vendor-biased]
- https://www.jerseywatch.com/compare/jersey-watch-vs-sports-connect [vendor-biased]
- https://www.jerseywatch.com/blog/sportsconnect-alternatives [vendor-biased]
- https://www.jerseywatch.com/blog/best-football-team-management-apps [vendor-biased]
- https://www.jerseywatch.com/blog/manage-youth-football-background-checks [vendor-biased]
- https://teamsnap.com/pricing
- https://www.softwares.com/software/teamsnap/pricing
- https://www.teamsnap.com/blog/announcements/teamsnap-unveils-teamsnap-one-next-generation-platform-future-youth-sports-technology
- https://www.teamsnap.com/blog/clubs-leagues/best-sportsengine-alternatives-playmetrics-acquisition [vendor-biased]
- https://leagueapps.com/blog/merchant-account-payment-gateways/
- https://www.softwareadvice.com/club-management/playmetrics-profile
- https://gc.com:443/pricing
- https://pricingsaas.com/companies/gamechanger
- https://www.hudl.com/solutions/youth/football

**User reviews and complaints**
- https://justuseapp.com/en/app/499597400/sportsengine/reviews (SportsEngine app, aggregator)
- https://apps.apple.com/ca/app/sportsengine/id499597400
- https://www.capterra.com/p/134125/SportsEngine/reviews (snippet only; 403)
- https://www.capterra.com/p/121500/Sports-Connect/reviews/ (snippet only; 403)
- https://www.getapp.com/recreation-wellness-software/a/sports-connect/ (snippet only)
- https://ca.trustpilot.com/review/sportsconnect.com (snippet only)
- https://ch.trustpilot.com/review/teamsnap.com
- https://www.capterra.com/p/123208/TeamSnap/reviews/ (snippet only)
- https://owatonnabasketball.sportngin.com/addemails (SE second-email help text, via search)
- https://sportsconnect.com/2021/04/19/never-miss-a-message-email-text-tips/
- https://helpme.teamsnap.com/article/1395-recipients-not-receiving-registration-emails

**Football tools, compliance, finance**
- https://apps.apple.com/us/app/-/id1037131444 (Platinum Play Counter)
- https://apps.apple.com/us/app/id1381229355 (Play Counter Pro)
- https://apps.apple.com/us/app/id1496619180 (USA Football Coach Planner)
- https://www.rookieme.com/play/clubs
- https://irp.cdn-website.com/df77740e/files/uploaded/JYFA_T_3.PDF
- https://gc.com/sport/football
- https://www.littleleague.org/partnerships/technology/
- https://youthsportsbusinessreport.com/?p=17460 (GameChanger ~$150M)
- https://www.jerseywatch.com/features/youth-sports-background-checks
- https://teamlinkt.com/?p=28505
- https://www.nationalsportsid.com/?p=185596
- https://ankored.com/
- https://cdn3.sportngin.com/attachments/document/b233-3541383/Roger_Allen_Baseball_Verification_Guidelines.pdf
- https://littleleague.org/downloads/residency-school-attendance-eligibility-requirements/
- https://www.gainesvillefl.gov/files/assets/public/v/1/parks-recreation-amp-cultural-affairs/documents/athletics/2024-pop-warner-registration-packet.pdf
- https://www.webull.com/news/15702552810685440 (Reliever)
- https://www.littleleague.org/university/articles/best-practices-for-your-leagues-finances/
- https://www.click2houston.com/news/local/2026/03/27/texas-youth-sports-leagues-a-world-with-little-oversight-what-families-can-do
- https://www.getapp.co.uk/compare/120347/2049660/jersey-watch/vs/teamlinkt (TeamLinkt org count)

**Internal documents read**
- /Users/jsiv/Projects/sports-mgmt/docs/beginnings.md
- /private/tmp/claude-501/-Users-jsiv-Projects-sports-mgmt/71fbe69b-879f-4b7e-936f-7f9f8983dedf/scratchpad/business_plan.txt (lines 230-380 read; sections 2, 3 and 6 not read in full)