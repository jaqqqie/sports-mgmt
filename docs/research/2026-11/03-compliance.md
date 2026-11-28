# Compliance research: youth sports management platform (Texas launch)

Research date: 2026-11-27. This is not legal advice. Items marked **[COUNSEL]** need an attorney. Items marked **[UNVERIFIED]** rest on secondary sources, on my recollection, or on a page I could not fetch in full this session. Read-only research: no files were written. No identifiers about the user or project were sent to any outside service.

Source note: citations are the URLs surfaced by the searches and fetches I ran. Where I relied on recollection rather than a retrieved page, I say so and give the expected primary-source location.

---

## 1. Summary

1. **COPPA is probably not triggered by the v1 design, but design to it anyway.** The FTC FAQ says COPPA "only covers information collected online from children" ([FTC FAQ](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)). Data typed in by parents or organizations is not obviously "collected from a child." The exposure points are child-facing features, actual knowledge that a child is submitting data, and general ambiguity. The plan's own "design now" posture is right. The amended Rule's compliance date (April 22, 2026) has passed ([Federal Register](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule)). The written security program, written retention policy, and separate consent for non-integral third-party disclosure are cheap to adopt now and align with Texas and other state law.
2. **Resolve the "available at any time" vs. "delete on schedule" tension with a two-tier model.**
   - Keep a durable, minimal **verification record** (an attestation).
   - Keep the **source images** only for a short, published window, then delete them.
   - Add a **legal hold** that suspends deletion for a specific child or dispute.
   - Details are in section 9. The plan's cited legal hook for retention is the amended COPPA Rule's requirement for a written retention policy. That rule has no fixed periods and prohibits indefinite retention ([Fenwick](https://www.fenwick.com/insights/publications/what-the-amended-coppa-rule-means-for-data-retention-practices); [Khan statement](https://www.ftc.gov/system/files/ftc_gov/pdf/statement-of-chair-lina-m-khan-re-coppa-amendments-1-16-2025.pdf)). It does not by itself mandate deletion of images for parent-supplied data, so keep the policy framed as data minimization and security.
3. **Texas SB 2420 (App Store Accountability Act) is in force and being enforced. The plan's "confirm status" note should be updated.**
   - The Fifth Circuit stayed the preliminary injunction on June 4, 2026.
   - The Supreme Court reportedly declined to vacate the stay (CCIA's page; secondary).
   - The merits appeal is still pending as far as I found.
   - Apple and Google are reportedly complying.
   - Developers must consume app-store age-category and parental-consent signals ([Reed Smith](https://www.reedsmith.com/our-insights/blogs/viewpoints/102kddh/texas-law-requires-age-verification-for-app-stores-and-developers/); [Apple developer notice](https://developer.apple.com/news/?id=2ezb6jhj)).
   - See section 3 for sources and caveats.
4. **Texas privacy statutes likely to bite.**
   - TDPSA: the small-business exemption probably covers an early startup, but selling sensitive data (which includes known-child data) still needs consent.
   - Breach law (Tex. Bus. & Com. Code 521.053): individual notice within 60 days; AG notice within 30 days if 250 or more Texans are affected.
   - Duty to use reasonable safeguards (521.052).
   - SB 140 (texts as telemarketing): private right of action under the DTPA for marketing texts.
   - TRAIGA (the AI act): narrow for private companies.
   - SCOPE Act (HB 18): partly enjoined, en banc rehearing granted October 28, 2026.
5. **Messaging is the nearest-term operational risk.**
   - Consent capture per guardian, a separate marketing opt-in, and a STOP/HELP flow are required.
   - 10DLC brand and campaign registration has a multi-day to multi-week lead time.
   - Do it before the pilot sends its first text.
   - The FCC "revoke-all" rule was narrowed on September 30, 2026. Effective-date sources conflict (section 4).
6. **Payments.**
   - SAQ A is achievable with hosted fields. However, PCI v4.0.1 added script-integrity criteria for iframe integrations (section 5).
   - Money-transmitter risk depends on funds-flow design. Use Stripe Connect with orgs as the merchant of record, and never hold funds yourself.
   - Fee pass-through is risky in Texas because of the surcharge ban in Tex. Bus. & Com. Code 604A.0021 (partly enjoined in older litigation).
   - Texas sales tax on SaaS is currently 80% of the charge, but the Comptroller is signaling changes.
7. **Background checks.** FCRA applies to volunteers as well as employees (vendor sources). The org is the "user" of the report. Store only the outcome, status, and dates, never the report contents. Put the standalone disclosure, authorization, and adverse-action steps in the CRA partner's flow.
8. **Safety.** The Safe Sport Authorization Act likely reaches local leagues that are sanctioned by a national governing body or that compete across state lines. Texas Family Code 261.101 imposes a duty on every person to report suspected child abuse. Build adult-to-minor messaging rules (no one-on-one adult/minor channels, guardian visibility) into the messaging architecture from day one.
9. **AI assistant.** Keep child data out of prompts. Use a commercial API with no-training terms and a DPA, and consider zero data retention. Disclose the LLM provider as a subprocessor.
10. **Accessibility.** The DOJ Title II web rule deadline was extended to April 26, 2027 (jurisdictions of 50,000 or more) and April 26, 2028 (smaller). It covers vendor-provided apps. City parks-and-rec customers will ask for WCAG 2.1 AA. The plan's "Year 2 audit" is too late for that segment.

---

## 2. Obligations table

Status key: yes / likely / no / unclear.

| Obligation | Applies? | What it requires | Product / architecture implication | When needed |
|---|---|---|---|---|
| COPPA (amended Rule) | Unclear, lean "no" for v1 | Applies to personal info collected online from children, or with actual knowledge. Written security program, retention policy, and separate consent for non-integral third-party disclosure. | No child accounts or child-facing inputs. No ads, sponsors, or analytics receiving child data. Written security program and retention policy anyway. Block under-13 sign-up. | Design now; policy docs before pilot |
| TDPSA (Tex. Bus. & Com. Code ch. 541) | Unclear (small-business exemption likely) | Exempt if SBA "small business," except no sale of sensitive data without consent. Known-child data is sensitive data. | Never sell or share child data. Honor access and delete requests via org admin. Build to the full standard. | Before pilot |
| Texas breach law (521.053) and safeguards (521.052) | Yes | Individual notice within 60 days. AG notice within 30 days if 250 or more TX residents. Vendors notify the data owner immediately. Reasonable procedures. | Incident-response runbook, breach-notification contract terms with orgs (the org may be the data owner), logging sufficient to scope a breach. | Before pilot |
| Texas SSN rules (501.001, 501.052) | Likely no (do not collect SSNs) | Restricts SSN use. Requires a privacy policy before requiring an SSN. | Do not collect SSNs. Redact them if they appear on uploaded documents. | Before pilot |
| SB 2420 App Store Accountability Act | Yes, if distributed on app stores in Texas | Set age rating. Use app-store age-category and consent signals. Treat rating changes as significant changes. | Native app builds must call the store age-signal and consent APIs. Gate features if parental consent is withdrawn. | Before app store |
| SCOPE Act (HB 18) | Unclear | Applies to "digital service providers" with known-minor users. Parts enjoined. En banc rehearing granted. | Monitor. Adult-only accounts limit exposure. **[COUNSEL]** | Later (monitor) |
| TRAIGA (HB 149) | Likely low | Intent-based prohibitions. AG may request AI-system information. 60-day cure. | Document the AI assistant's purpose and guardrails. | Before AI launch |
| Other state kids' privacy laws (CA, others) | Likely at expansion | CA AADC partly in effect after the Ninth Circuit's March 2026 ruling. CCPA minors rules. | Age-handling and DPIA-style assessments before national launch. | Later |
| FERPA | No (likely) | Applies to schools or agencies that receive Department of Education funds. | Treat report cards as sensitive anyway. Do not pose as a school official. | Before pilot (policy) |
| TCPA (SMS) | Yes | Prior express consent for informational texts. Prior express written consent for marketing. Revocation handling. | Per-guardian consent ledger, STOP/HELP, no pre-checked boxes, separate marketing opt-in. | Before pilot |
| Texas SB 140 (marketing texts) | Yes for marketing texts | Texts count as telephone solicitation. Violations are actionable under the DTPA. | Keep marketing texts separate from operational texts. Check Texas quiet-hour rules. **[COUNSEL]** | Before pilot |
| A2P 10DLC | Yes | Brand and campaign registration. Opt-in proof. Privacy policy and terms URLs required by some providers from June 30, 2026. | Register early. Separate campaigns for operational vs. marketing. | Before pilot |
| CAN-SPAM | Yes for commercial email | Physical address, opt-out, no deceptive headers. | Unsubscribe for marketing. Operational mail is exempt but keep it clearly transactional. | Before pilot |
| PCI DSS (SAQ A) | Yes | Hosted fields. v4.0.1 script and header criteria for iframe integrations. | Never touch card data. Choose a redirect or confirm iframe criteria with Stripe. | Before payments |
| Money transmission | Unclear | State and federal licensing risk if you hold or move funds for others. | Destination charges via Stripe Connect, orgs as merchant of record, no platform custody. **[COUNSEL]** | Before payments |
| 1099-K | Yes, but Stripe files | Card payments have no minimum reporting threshold. | Collect TIN through Connect onboarding. Do not build your own filing. | Before payments |
| Surcharge / fee pass-through | Likely restricted in TX | Texas surcharge ban 604A.0021 (enforceability disputed). Card-network surcharge caps. | Prefer a platform fee line item disclosed as such. Avoid card-specific surcharges until counsel signs off. | Before payments |
| Texas sales tax on SaaS | Likely | Taxed as a data processing service on 80% of the charge. | Tax engine or CPA setup. Watch the Comptroller's rule changes. | Year 1 (before first org invoice) |
| FCRA | Yes for coach checks | Disclosure, authorization, pre-adverse and adverse action. Applies to volunteers. | CRA partner runs the flow. Store only status and dates. | Before background-check feature |
| Safe Sport Authorization Act | Likely for many orgs | Reporting duty, abuse-prevention policy, limits on one-on-one contact. | Messaging rules. Reporting workflow for staff. | Before pilot (messaging design) |
| Texas mandatory reporting | Yes (every person) | Immediate report of reasonable cause to believe abuse or neglect. | Report-concern flow and AI-assistant escalation. | Before pilot |
| ADA / WCAG for public entities | Likely for city customers | DOJ Title II rule deadlines April 26, 2027 / 2028. | WCAG 2.1 AA conformance, VPAT. | Before first public-entity customer |

---

## 3. Detail by topic

### 3.1 COPPA

- **Compliance date.** The amended Rule's compliance date was April 22, 2026, with a few carve-outs ([Federal Register](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule); [Hunton](https://www.hunton.com/privacy-and-cybersecurity-law-blog/coppa-rule-amendment-compliance-deadline-approaches); [BBB National Programs](https://bbbprograms.org/media/insights/blog/coppa-amended)).
- **Does it apply when only parents hold accounts?**
  - The FTC FAQ says COPPA covers information "collected online from children." It says the Rule applies to general-audience operators with "actual knowledge that a particular visitor is a child" ([FTC FAQ](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)). I could not read the FAQ's section on schools and other organizations (truncated), so I cannot say how the FTC treats data supplied by an organization on a child's behalf.
  - Reading: parent- or org-entered child data is arguably outside COPPA. It becomes riskier if kids use the app (player profiles, chat, photo uploads), if the service is "directed to children," or if any child-originated data flows in.
  - I did not find authority squarely on a parent-held-account youth sports platform. **[COUNSEL]**
- **New requirements worth adopting regardless.**
  - Written information security program, with the amended Rule's more specific requirements on third-party oversight ([Davis Polk](https://www.davispolk.com/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect)).
  - Written retention policy stating purpose, business need, and timeframe, published in the privacy notice rather than just linked. The Rule sets no fixed periods, and indefinite retention is prohibited ([Fenwick](https://www.fenwick.com/insights/publications/what-the-amended-coppa-rule-means-for-data-retention-practices)).
  - Separate verifiable parental consent for disclosures to third parties that are not integral to the service, such as targeted advertising ([Hunton](https://www.hunton.com/privacy-and-cybersecurity-law-blog/coppa-rule-amendment-compliance-deadline-approaches)). Treat ads, sponsor targeting, product analytics SDKs, and LLM providers as potential third-party disclosures. Avoid them for child data, or make sure each qualifies as "integral" (service-provider) use.
  - Whether LLM-provider disclosure counts as integral is **[UNCLEAR] [COUNSEL]**.
- **Plan wording.** Section 9.3 says deletion on a published schedule is something "the amended COPPA Rule requires." More precisely, the Rule requires a written policy and bars indefinite retention. Fix the wording so it is not over-cited.

### 3.2 Texas

**SB 2420 (App Store Accountability Act, Tex. Bus. & Com. Code ch. 121, effective Jan 1, 2026).**
- Developer duties: set an age rating, use app-store signals to verify age category and parental consent, and recognize that Apple treats an age-rating change as a significant change. Developers decide when a change is "significant" ([Reed Smith](https://www.reedsmith.com/our-insights/blogs/viewpoints/102kddh/texas-law-requires-age-verification-for-app-stores-and-developers/); [Apple](https://developer.apple.com/news/?id=btkirlj8); statute: [SB 2420 enrolled text](https://capitol.texas.gov/tlodocs/89R/billtext/html/SB02420F.HTM)).
- Litigation: the Fifth Circuit stayed the preliminary injunction on June 4, 2026. The panel reportedly applied intermediate scrutiny and criticized the universal injunction ([SCOTUSblog](https://www.scotusblog.com/2026/06/texas-asks-court-to-leave-in-place-age-verification-and-parental-consent-law-on-apps/); [Eric Goldman](https://blog.ericgoldman.org/?p=28956); [Bloomberg Government](https://news.bgov.com/litigation/block-on-texas-phone-app-age-law-lifted-temporarily)). CCIA's page says the Supreme Court declined to vacate the stay ([CCIA](https://ccianet.org/litigation/ccia-v-paxton/)). I found no merits ruling. My newest source was dated June 2026, so check for later developments **[UNVERIFIED after June 2026] [COUNSEL]**.
- Bottom line: treat the law as enforceable. Implement store-signal handling in the native app build.

**TDPSA (ch. 541).**
- Applies to businesses that operate in Texas and process personal data. Small businesses as defined by the SBA are exempt except that they cannot sell sensitive data without consent ([Baker Hostetler](https://bakerlaw.com/insights/texas-data-privacy-and-security-act-decoding-the-small-business-exception); [Texas State Law Library](https://sll.texas.gov/spotlight/2024/07/texas-data-privacy-and-security-act)).
- "Child" means under 13. A "known child" is one the controller has actual knowledge of, or willfully disregards, the child's age. Data from a known child is sensitive. The statute treats COPPA-compliant verifiable parental consent as satisfying the consent requirement ([TrustArc summary and 88R bill analysis](https://capitol.texas.gov/tlodocs/88R/analysis/pdf/HB00004E.pdf); [Texas AG COPPA page](https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-privacy-rights/childrens-online-privacy-protection-act)). I could not fetch the statutory text of 541.001/541.002, so verify.
- Open issue: whether child data supplied by a parent counts as "collected from a known child." Platform vs. organization as controller/processor is also unsettled. **[COUNSEL]**

**SCOPE Act (HB 18).** The Fifth Circuit panel ruled July 24, 2026 (Section 230 preemption of the monitoring and filtering requirement). On October 28, 2026 the court granted en banc rehearing and vacated that panel opinion. No en banc decision was found ([Texas Policy Research](https://www.texaspolicyresearch.com/fifth-circuit-blocks-key-scope-act-provision/); [Recording Law](https://www.recordinglaw.com/news/fifth-circuit-en-banc-texas-scope-act/); [Bloomberg Law](https://news.bloomberglaw.com/litigation/fifth-circuit-keeps-texas-online-safety-law-partially-blocked)). Applicability to an adult-account youth sports platform is unclear. **[COUNSEL]**

**Breach law.** Individual notice without unreasonable delay and no later than 60 days. AG notice (electronic form) as soon as practicable and no later than 30 days when 250 or more Texans are affected. A party maintaining data it does not own must notify the owner immediately ([Tex. Bus. & Com. Code 521.053](https://texas.public.law/statutes/tex._bus._&_com._code_section_521.053); [statute index](https://statutes.capitol.texas.gov/Docs/BC/htm/BC.521.htm)). Section 521.052 requires reasonable procedures and destruction of records the business will not keep ([521.052](https://texas.public.law/statutes/tex._bus._and_com._code_section_521.052)). The listed definition of "sensitive personal information" was not retrieved. **[COUNSEL]**

**SSNs and birth certificates.** I found no Texas rule specifically about storing birth certificates. SSN rules are in Chapter 501 ([BC.501](https://statutes.capitol.texas.gov/Docs/BC/htm/BC.501.htm)). Birth certificates can be identity-theft material, so apply SSN-level handling. Verify whether the 521 definition of sensitive personal information reaches them. **[UNVERIFIED]**

**TRAIGA (HB 149).** Effective January 1, 2026. Prohibitions have an intent element. The AG has exclusive enforcement, a 60-day cure period, and can demand high-level AI system information. Penalty figures conflict across sources, so check the statute ([Haynes Boone](https://www.haynesboone.com/news/publications/texas-responsible-artificial-intelligence-governance-act-what-businesses-need-to-know); [Greenberg Traurig](https://gtlaw.com/en/insights/2025/6/traiga-key-provisions-of-texas-new-artificial-intelligence-governance-act); [Texas AG](https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-ai-rights)).

**Other states at expansion.**
- California AADC: the Ninth Circuit on March 12, 2026 narrowed the injunction. Many provisions took effect after the mandate on April 3, 2026. Data-use restrictions and the dark-patterns provision stay enjoined ([Holland & Knight](https://www.hklaw.com/en/insights/publications/2026/03/ninth-circuit-issues-mixed-ruling-on-california-age-appropriate-design-code-act); [Cooley](https://www.cooley.com/news/insight/2026/2026-03-30-netchoice-v-bonta-ninth-circuit-narrows-injunction-against-californias-ageappropriate-design-code-act)).
- Vermont, Nebraska, and South Carolina have design-code laws ([EPIC](https://epic.org/ninth-circuit-deals-another-blow-to-big-techs-campaign-for-broad-immunity-from-regulation-allows-parts-of-californias-design-code-to-go-into-effect/)). I did not research effective dates.
- CCPA/CPRA minors rules (opt-in before selling data of consumers under 16) and the Maryland Kids Code: not researched this session. **[UNVERIFIED]**

### 3.3 Education records (report cards)

FERPA covers educational agencies and institutions that receive Department of Education funds ([Dept. of Education](https://studentprivacy.ed.gov/faq/which-educational-agencies-or-institutions-does-ferpa-apply)). A private league that does not enroll students or receive such funds is likely outside it. My inference rests on general scope guidance, since no source addressed youth leagues. Where a public-entity customer (city parks and rec) is the record holder, FERPA is still not likely, but confirm per customer. **[COUNSEL]** Regardless of FERPA:
- A report card is sensitive. Collect only the fields needed (grade level, school, term), not the full document, wherever the league's rule allows. The minimization question is whether a league rule requires the document itself.
- Parents' consent to share with the league should be explicit in the registration flow.

### 3.4 Messaging

**TCPA.**
- Informational texts need prior express consent. Marketing texts need prior express written consent. Per-guardian consent is needed, because each guardian is a separate recipient and numbers can be reassigned. The statutory background is in 47 U.S.C. 227 and 47 C.F.R. 64.1200 (primary text not fetched this session). **[UNVERIFIED]**
- FCC "revoke-all" rule: the effective date was pushed to January 31, 2027. On September 30, 2026 the FCC adopted a narrowing order. It lets callers apply an opt-out to the category of informational messages targeted, and lets them designate an exclusive revocation method. Sources disagree on the effective date: Nelson Mullins says November 25, 2026, Hunton says 30 days after Federal Register publication ([Burr](https://www.burr.com/telephone-consumer-protection-act/the-fcc-delays-effective-date-of-tcpa-revoke-all-rule-until-january-31-2027); [Manatt](https://www.manatt.com/insights/newsletters/client-alert/fcc-replaces-revoke-all-rule-and-permits-callers-to-designate-an-exclusive-revocation-method); [Nelson Mullins](https://www.nelsonmullins.com/insights/alerts/fcc-download/all/fcc-adopts-overhaul-of-tcpa-consent-revocation-rules-revoke-all-narrowed-exclusive-opt-out-methods-permitted-and-fraud-alert-exemption-expanded); [Hunton](https://www.hunton.com/insights/legal/fcc-adopts-clarifying-changes-to-the-tcpa-revoke-all-rule-to-be-effective-30-days-after-publication)). Treat any reasonable opt-out as honored and implement within 10 business days or faster. I recall that a 2025 court vacated the "one-to-one consent" lead-generation rule. **[UNVERIFIED]**
- Texas SB 140 (effective Sept 1, 2025) puts texts under the state telephone-solicitation chapters, makes violations of Chapters 304 and 305 actionable under the DTPA with a private right of action, and allows stacking of recoveries. The AG says consent-based text programs are not subject to registration ([Morgan Lewis](https://www.morganlewis.com/pubs/2025/09/texas-telephone-solicitation-law-now-covers-text-messages); [Kelley Drye FAQ](https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/texas-mini-tcpa-law-faqs-for-marketing-texts); [Paul Hastings](https://paulhastings.com/insights/ph-privacy/marketing-texts-in-texas-sb-140-broadens-state-telemarketing-regulations)). Texas calling-hour limits for solicitation are **[UNVERIFIED]**. Default to 9am to 9pm local time for anything marketing-like.
- Operational vs. marketing: schedule changes, game cancellations, and weather or emergency alerts are informational. Keep them in a separate sender and campaign from anything promotional (sponsor offers, upsells, fundraisers). Never include sponsor marketing in operational messages. Quiet hours for operational alerts should be configurable, with a documented override for true emergencies, such as lightning or field closures.

**A2P 10DLC.**
- Brand registration plus campaign registration through The Campaign Registry. Reported timelines range from a few business days to 1 to 4 weeks. Fees are in the single or low double digits per step. Sources are vendor blogs and conflict ([Twilio vetting FAQ](https://support.twilio.com/hc/en-us/articles/11587910480155-A2P-10DLC-Campaign-Vetting-FAQ); [Microsoft guidance](https://learn.microsoft.com/en-us/azure/communication-services/concepts/sms/ten-digit-long-code-guidelines); [Twilio changelog](https://www.twilio.com/en-us/changelog/a2p-10dlc-campaign-registration-will-require-privacy-policy-and-)).
- From June 30, 2026, Twilio requires privacy policy and terms URLs for new campaigns. Registration is likely per sending entity (the org or the platform as ISV). That is a model decision. **[COUNSEL] [UNVERIFIED]**
- Start registration at least four weeks before the pilot.

**CAN-SPAM.** Applies to commercial email. Requires a valid physical address, a working opt-out honored within 10 business days, and no deceptive headers. Transactional and relationship messages are exempt from the opt-out requirement but not from the false-header rules (FTC compliance guide: https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business, not fetched this session).

### 3.5 Payments

- **Stripe Connect.** Stripe collects KYC from connected accounts. The platform has its own obligations and can take on or push down loss liability ([Stripe: manage risk](https://docs.stripe.com/connect/manage-risk); [Stripe: marketplace compliance](https://stripe.com/resources/more/marketplace-compliance-responsibilities); [Connected Account Agreement](https://stripe.com/connect/account-terms)). Platform responsibilities in the Stripe docs include onboarding and terms flow-down.
- **PCI.** Hosted fields keep you at SAQ A. But PCI DSS v4.0.1 moved the 6.4.3 and 11.6.1 script-integrity controls into the SAQ A eligibility criteria for iframe integrations. A full redirect avoids the criterion. An iframe needs either your own controls or written assurance from the compliant provider ([PCI SSC FAQ](https://www.pcisecuritystandards.org/faqs/1588/); [PCI SSC blog](https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants); [Akamai](https://www.akamai.com/blog/security/pci-dss-v4-0-1-changes-qualify-saq-a)). The scope of "site" vs. "page" is unsettled. Confirm with Stripe.
- **Money transmission.** I found no US-specific source this session. Stripe's own docs say the platform does not control the funds. Keep destination charges, never hold or settle funds yourself, avoid a stored-balance feature, and get a written opinion on the platform fee and markup. The payment-processor and agent-of-payee exemptions (FinCEN guidance, state exemptions) are from my recollection. **[COUNSEL] [UNVERIFIED]**
- **1099-K.** The One Big Beautiful Bill reinstated the $20,000 and 200-transaction threshold for third-party network transactions. Payment card transactions have no minimum threshold ([IRS](https://irs.gov/newsroom/irs-issues-faqs-on-form-1099-k-threshold-under-the-one-big-beautiful-bill-dollar-limit-reverts-to-20000); [IRS FAQs](https://www.irs.gov/newsroom/form-1099-k-faqs-general-information)). Stripe acts as the payment settlement entity. Confirm in Stripe's tax-reporting docs that Stripe, not the platform, files for connected accounts. **[UNVERIFIED]** Many orgs are nonprofits. Reporting still applies to gross payments, so tell orgs to expect a 1099-K.
- **Refunds and chargebacks.** Define who bears dispute losses (platform vs. org) in the Connect configuration and in the org agreement. Publish a refund policy that registration pages display before payment. Disputes with multiple guardians: only the paying guardian should be able to request a refund.
- **Surcharging and fee pass-through.**
  - Tex. Bus. & Com. Code 604A.0021 bars a seller from surcharging credit card buyers. A 2018 federal ruling (Rowell v. Paxton) permanently enjoined enforcement against some merchants. The Texas State Law Library says enforceability is unclear. Reform bills found did not appear to have passed ([604A.0021](https://texas.public.law/statutes/tex._bus._&_com._code_section_604a.0021); [Texas State Law Library](https://sll.texas.gov/faqs/credit-card-surcharge/)).
  - Card networks: Visa limits surcharges to 3% and Mastercard to 4% today. A Visa/Mastercard merchant settlement received preliminary approval on June 9, 2026 and would allow surcharging at the lower of 3% or cost of acceptance. It still needs final approval ([Visa](https://corporate.visa.com/en/sites/visa-perspectives/company-news/visa-statement-mdl-settlement.html); [Payments Dive](https://www.paymentsdive.com/news/visa-mastercard-reach-legal-pact-with-merchants/805137/)).
  - Practical rule: present the platform fee and processing fee as a disclosed, separately itemized service fee on all payment types, not a credit-card-only add-on. Do not market it as a "convenience fee" without counsel. **[COUNSEL]**
- **Texas sales tax on SaaS.** Texas taxes hosted software as a data processing service on 80% of the charge (about 6.6% effective at an 8.25% combined rate). Comptroller Rule 3.330 governs. Sources report that the Comptroller moved in 2026 to exempt some marketplace and platform fees and to narrow data-processing taxes. No SaaS-specific change confirmed ([Texas CPA](https://www.tx.cpa/news-publications/news-announcements/article/2026/02/06/data-processing-services-saas-and-software-licenses); [Avalara](https://www.avalara.com/blog/en/north-america/2026/10/texas-comptroller-ends-data-processing-tax-marketplace-fees.html); [Holland & Knight](https://www.hklaw.com/en/insights/publications/2026/09/about-face-texas-comptroller-signals-willingness-to-walk-back-data)). Whether the platform's per-registration fee is taxable differs from the annual subscription. CPA question.

### 3.6 Background checks (FCRA)

- FCRA reaches volunteers and contractors, not only employees (vendor sources only). The standalone-disclosure rule, signed authorization, pre-adverse-action notice with a copy of the report and the summary of rights, and final adverse-action notice all apply to the organization as the user of the report ([SHRM](https://www.shrm.org/topics-tools/news/talent-acquisition/background-check-disclosure-forms-must-clear-standalone); [Checkr](https://checkr.com/resources/articles/background-check-legal-requirements); statute 15 U.S.C. 1681b, not fetched).
- A platform that only facilitates can be viewed as a reseller or a mere conduit. Whether it becomes a consumer reporting agency depends on whether it assembles or evaluates report content. **[COUNSEL]**
- What the platform may store and show: a status (clear, not clear, pending, expired), the check date, the expiry date, the CRA partner's reference ID, and the organization's own decision. Do not store or display the report contents, criminal record details, or SSN. Admins who can see status should be limited to those with a need to know. Report disputes go to the CRA partner.
- State and local overlays on youth-sport checks, including Texas, were not researched. **[UNVERIFIED]**

### 3.7 Safety

- **Safe Sport Authorization Act (36 U.S.C. 220541 and related).** Covers national governing bodies, Paralympic organizations, amateur sports organizations sanctioned by them, and a catch-all for organizations competing in interstate or international events whose adult members interact with minors. Covered adults must report suspected child sexual abuse to law enforcement within 24 hours. Orgs must have policies against retaliation and limits on one-on-one contact ([36 U.S.C. 220541](https://www.govinfo.gov/link/uscode/36/220541); [Congress.gov S.534](https://www.congress.gov/115/bills/s534/BILLS-115s534es.pdf); [Little League](https://www.littleleague.org/player-safety/child-protection-program/safesport-resources-parents/); [MinistrySafe](https://MinistrySafe.com/wp-content/uploads/2021/11/New-Legislation-Sexual-Abuse-in-Youth-Sport-2-9-2018.pdf)). Whether a given local rec league is covered depends on sanctioning and interstate competition. Sources differ on reach. **[COUNSEL]**
- **Texas.** Every person with reasonable cause to believe a child has been abused or neglected must report immediately ([Tex. Fam. Code 261.101](https://texas.public.law/statutes/tex._fam._code_section_261.101); [Child Welfare Information Gateway](https://www.childwelfare.gov/resources/mandatory-reporting-child-abuse-and-neglect-texas/)). The platform's staff and AI assistant could encounter such statements in messages or support chats. Have a documented escalation path. Whether the platform itself has a duty when it only hosts content is **[COUNSEL]**.
- **Messaging architecture.** Build the following in, and let orgs configure a stricter version:
  - No private one-to-one adult-to-minor channels. Default to group threads with at least two adults or with a guardian copied.
  - Minors do not get direct messaging in v1.
  - Guardians see every thread involving their child.
  - Admins can audit threads; message deletion by coaches is disabled for threads involving a minor.
  - A "report a concern" button routes to the org's designated safety contact and to the platform.

### 3.8 and 3.9 Document handling and the retention tension

See section 4 below for the pattern. Standard controls for minors' identity documents:
- Encryption in transit and at rest, with per-tenant keys where feasible.
- Private object storage. Short-lived signed URLs. No public links.
- Role-based access: only designated registrars of the child's own org can view. Every view and download is logged with user, time, and reason.
- Redaction at upload where possible (SSN, full address on the birth certificate).
- Malware scanning on upload.
- Backups subject to the same deletion schedule, or deletion propagated within a stated period.
- Exports watermarked or disabled.
- Test restore, and prove deletion with a deletion receipt.

### 3.10 AI assistant

- Commercial API terms: both major vendors say API traffic is not used to train models, and offer zero data retention (ZDR) on request. Default retention figures conflict across sources (7 vs. 30 days). Anthropic's updated DPA is reported to be incorporated into its Commercial Terms from January 1, 2026 ([Anthropic: API and data retention](https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention); [Anthropic Commercial Terms](https://www.anthropic.com/legal/commercial-terms); [DeepLearning.AI](https://www.deeplearning.ai/the-batch/comparing-openai-and-anthropics-data-retention-policies)). Verify the current terms before signing. No source I found addresses children's data under COPPA with these vendors. **[COUNSEL]**
- Design: the help assistant should answer from public documentation only (retrieval over docs). Do not pass child records, documents, or free-text messages. If account context is needed, pass opaque IDs and fetch data server-side with the user's own permissions. Strip names, birthdates, addresses, and phone numbers before sending. Log prompts without personal data. Disclose the vendor as a subprocessor and in the privacy notice.
- TRAIGA: document purpose and safeguards. Say clearly when a user is talking to an AI.

### 3.11 Accessibility

- DOJ's interim final rule (April 20, 2026) moved the Title II web and mobile-app compliance dates to April 26, 2027 (populations of 50,000 or more) and April 26, 2028 (smaller entities and special districts). Standard: WCAG 2.1 AA. Apps provided by contractors for the public entity are covered, with a narrow exception for third-party content that has no arrangement with the entity. The underlying ADA duties are not suspended, and DOJ may make further changes ([Federal Register](https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web); [Reed Smith](https://www.reedsmith.com/articles/doj-extends-digital-accessibility-compliance-dates-under-title-ii-of-the-ada/); [UNC SOG](https://www.sog.unc.edu/blogs/coates-canons/deadlines-comply-ada-web-accessibility-requirements-extended-one-year); [ADA Title III News](https://www.adatitleiii.com/2026/04/doj-extends-ada-title-ii-website-accessibility-deadlines-for-governmental-entities-but-litigation-and-compliance-risks-remain/)). Exact day was inconsistent across sources (April 26 vs. 27). The Federal Register page redirected to a block page when fetched.
- HHS's separate Section 504 web rule dates (May 11, 2026 and May 10, 2027) were not extended per Reed Smith. Check for any later HHS action.
- Implication: sales to city parks-and-rec leagues will include a WCAG 2.1 AA conformance requirement and probably a VPAT. Move the audit from Year 2 to before the first public-entity contract. Include native mobile and PDF/exports.

---

## 4. Resolving "available at any time" vs. "delete on a schedule"

**Principle.** The dispute need is about the **decision**, not the **image**. Keep proof that a qualified person verified eligibility under defined rules. Keep the image only as long as a contest can realistically arise.

**Recommended model.**

1. **Verification record (kept longer, minimal PII).** Fields: child ID, season, eligibility rule and version, county or district claimed, document types reviewed, document identifiers that cannot reconstruct the document (for example last four characters of the bill account number, document date, issuer), reviewer ID, timestamp, decision, notes, and a cryptographic hash of each image (so you can later prove which file was reviewed without keeping it). Audit-log every change. Keep for a published period such as the season plus the league's protest and appeal window plus a defined buffer (for example 12 to 24 months, set by the org's rules). Counsel and orgs decide the exact period.
2. **Source images (kept briefly).** Delete after verification plus a short grace period (for example 30 to 90 days) or at season close, whichever is the org's rule. The image is the highest-risk item (birth certificate, utility bill with address and account number).
3. **Legal hold and dispute freeze.** An org admin or the platform can place a hold on a child or case. Holds suspend deletion, are logged, require a reason, and expire or are reviewed periodically.
4. **Re-verification.** If a challenge arrives after deletion, the org asks the family to resubmit. The record shows what was reviewed before.
5. **Retention clocks per document type.** Birth certificate: verify once, record the fact, delete the image (age is stable). Utility bill: shortest. Report card: shortest, or collect only the fields. Physicals: follow the org's rules, but treat as health data and keep the shortest period.
6. **Org agreement.** The organization is the party that decides whether it needs the image. Give the org settings within platform minimums. Put the retention schedule in the published policy and in the data processing terms.
7. **Honest disclosure.** The product promise should be "a verified record is available at any time," not "the document is available at any time." Tell the founders this wording matters in sales material.

Legal basis for this approach: COPPA's retention provision requires keeping data only as long as reasonably necessary ([Fenwick](https://www.fenwick.com/insights/publications/what-the-amended-coppa-rule-means-for-data-retention-practices)), and Texas 521.052 requires destroying records you will not keep ([521.052](https://texas.public.law/statutes/tex._bus._and_com._code_section_521.052)). Whether any league or county rule requires retaining the document itself is **[COUNSEL] and a question for each org**.

---

## 5. Candidate non-negotiable rules for the project constitution

1. **Data minimization.** Collect only fields a league needs for an eligibility decision. No SSNs, no full-document storage where a verified attribute will do. Every new field needs a written purpose.
2. **Two-tier document handling.** Eligibility documents are stored as short-lived images plus a durable verification record. No code path keeps an image beyond its retention clock unless a logged legal hold exists.
3. **Retention is enforced by code, not policy text.** Every stored artifact has a retention class. A scheduled job deletes, propagates to backups and search indexes, and emits a deletion receipt. Published schedule and system behavior must match.
4. **Tenant isolation.** Row-level security on every table. Cross-tenant access is impossible by default, tested in CI, and any cross-org view (such as a league portal) is explicit and scoped.
5. **Audit logs on eligibility and money.** Append-only logs for every view or download of a sensitive document, every eligibility change, every refund or payout setting change, and every role change. Logs contain no document contents.
6. **Least privilege.** Sensitive documents visible only to roles that need them, per child, per org. Admin access to production data requires MFA and a logged reason.
7. **No card data, ever.** Stripe-hosted fields only. Any change that touches the payment page goes through the PCI script-integrity review.
8. **No child data to third parties without a recorded legal review.** Ads, sponsors, analytics SDKs, data brokers, and AI providers get no child data by default. No sale or sharing of child data, ever.
9. **No under-13 accounts and no child-facing messaging in v1.** Any change needs a COPPA review first.
10. **Messaging consent is a data model.** Per-guardian, per-channel, per-purpose consent records with timestamp, source, and wording version. Operational and marketing messages use separate senders. Opt-outs are honored immediately across all channels the platform controls.
11. **Safe-by-default adult-to-minor communication.** No one-on-one adult/minor channels. Guardians see their child's threads. Reporting flow exists before any messaging ships.
12. **AI assistant sees no personal data.** Prompts contain only documentation context and the user's question, with personal identifiers stripped. Provider is on a no-training, no-retention (or minimal retention) commercial contract.
13. **Background-check data is status only.** Store result status and dates, never report contents. The CRA partner owns the FCRA workflow.
14. **Breach readiness.** A written incident runbook meets the 30-day AG and 60-day individual clocks, with a named owner and tested contacts. Vendors must notify immediately.
15. **Accessibility is a release gate.** WCAG 2.1 AA conformance for every new screen.
16. **Compliance claims match reality.** Privacy policy, retention schedule, and sales material must describe what the system actually does. Changes to either are reviewed together.

---

## 6. Questions for counsel

1. COPPA: Given parent-held accounts and parent- or org-supplied child data, is the platform an "operator" collecting information "from a child"? Does an org's registration of a child change that? Does the FTC position on organization-provided consent matter here?
2. Does a youth-sports app, with child-focused content or features, risk being "directed to children"?
3. Is an LLM provider a disclosure that needs separate parental consent under the amended COPPA Rule, or an integral service provider? What contract terms make it integral?
4. TDPSA: Does the platform qualify as a small business now, and at what point does that change? Is the platform a controller or a processor for org-supplied data? Does data about a known child supplied by a parent count as "collected from a known child"?
5. SB 2420: What exactly must the developer do on each platform, how often must age signals be refreshed, and what counts as a "significant change"? Current status of the Fifth Circuit merits appeal.
6. SCOPE Act: Is the platform a "digital service provider" with "known minors" if only adults register accounts?
7. Is there any Texas, county, or league rule that requires retaining the eligibility document itself, and for how long? Who is the data owner for breach notification, the org or the platform?
8. Do birth certificates, utility bills, and physicals count as "sensitive personal information" under Texas 521? Are health forms covered by any health-privacy law (Texas Medical Records Privacy Act, HIPAA if a covered entity partner is involved)?
9. TCPA/SB 140: Is registration consent sufficient for operational texts? What is required for per-guardian consent, and for shared or reassigned numbers? Texas calling-hour limits. Who is the "sender" (the org or the platform) for 10DLC and for liability?
10. Money transmission: Does the funds flow (destination charges, platform fee, markup, payouts to orgs) fall under a processor or agent-of-payee exemption in Texas and the states of expansion? Do we need a written opinion before launch?
11. Fee pass-through: Can the platform fee and processing markup be presented to parents under Texas 604A.0021 and the card network rules? How should it be labeled?
12. Texas sales tax: Is the per-registration platform fee a taxable data-processing service? Effect of the Comptroller's 2026 changes. Do orgs owe sales tax on registration fees?
13. FCRA: Does the platform's role make it a consumer reporting agency or a reseller? What is the minimum it may display? Who holds the disclosure and authorization?
14. Safe Sport: Which pilot orgs are covered? Does the platform need its own reporting policy? Should the platform enforce the messaging rules or merely support them?
15. Insurance, terms of service, and data-processing terms: what indemnities and allocation of regulatory responsibility to the org are appropriate?
16. ADA: Contract language for public-entity customers (WCAG 2.1 AA warranty, VPAT).

---

## 7. Sources

**COPPA and children's privacy**
- Federal Register, COPPA Rule final amendments (April 22, 2025): https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule
- FTC COPPA FAQ: https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions
- Fenwick, retention practices: https://www.fenwick.com/insights/publications/what-the-amended-coppa-rule-means-for-data-retention-practices
- Hunton: https://www.hunton.com/privacy-and-cybersecurity-law-blog/coppa-rule-amendment-compliance-deadline-approaches
- Davis Polk: https://www.davispolk.com/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect
- BBB National Programs: https://bbbprograms.org/media/insights/blog/coppa-amended
- Khan statement: https://www.ftc.gov/system/files/ftc_gov/pdf/statement-of-chair-lina-m-khan-re-coppa-amendments-1-16-2025.pdf

**Texas**
- SB 2420 text: https://capitol.texas.gov/tlodocs/89R/billtext/html/SB02420F.HTM
- Reed Smith on SB 2420: https://www.reedsmith.com/our-insights/blogs/viewpoints/102kddh/texas-law-requires-age-verification-for-app-stores-and-developers/
- Apple developer notices: https://developer.apple.com/news/?id=2ezb6jhj and https://developer.apple.com/news/?id=btkirlj8
- SCOTUSblog: https://www.scotusblog.com/2026/06/texas-asks-court-to-leave-in-place-age-verification-and-parental-consent-law-on-apps/
- Bloomberg Government: https://news.bgov.com/litigation/block-on-texas-phone-app-age-law-lifted-temporarily
- Eric Goldman: https://blog.ericgoldman.org/?p=28956
- CCIA v. Paxton: https://ccianet.org/litigation/ccia-v-paxton/
- SCOPE Act: https://www.texaspolicyresearch.com/fifth-circuit-blocks-key-scope-act-provision/ ; https://www.recordinglaw.com/news/fifth-circuit-en-banc-texas-scope-act/ ; https://news.bloomberglaw.com/litigation/fifth-circuit-keeps-texas-online-safety-law-partially-blocked
- TDPSA: https://bakerlaw.com/insights/texas-data-privacy-and-security-act-decoding-the-small-business-exception ; https://sll.texas.gov/spotlight/2024/07/texas-data-privacy-and-security-act ; https://capitol.texas.gov/tlodocs/88R/analysis/pdf/HB00004E.pdf ; https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-privacy-rights/childrens-online-privacy-protection-act
- Breach and safeguards: https://texas.public.law/statutes/tex._bus._&_com._code_section_521.053 ; https://texas.public.law/statutes/tex._bus._and_com._code_section_521.052 ; https://statutes.capitol.texas.gov/Docs/BC/htm/BC.521.htm
- SSN chapter: https://statutes.capitol.texas.gov/Docs/BC/htm/BC.501.htm
- TRAIGA: https://www.haynesboone.com/news/publications/texas-responsible-artificial-intelligence-governance-act-what-businesses-need-to-know ; https://gtlaw.com/en/insights/2025/6/traiga-key-provisions-of-texas-new-artificial-intelligence-governance-act ; https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint/consumer-ai-rights
- SB 140: https://www.morganlewis.com/pubs/2025/09/texas-telephone-solicitation-law-now-covers-text-messages ; https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/texas-mini-tcpa-law-faqs-for-marketing-texts ; https://paulhastings.com/insights/ph-privacy/marketing-texts-in-texas-sb-140-broadens-state-telemarketing-regulations
- Texas mandatory reporting: https://texas.public.law/statutes/tex._fam._code_section_261.101 ; https://www.childwelfare.gov/resources/mandatory-reporting-child-abuse-and-neglect-texas/
- Surcharge law: https://texas.public.law/statutes/tex._bus._&_com._code_section_604a.0021 ; https://sll.texas.gov/faqs/credit-card-surcharge/
- Sales tax: https://www.tx.cpa/news-publications/news-announcements/article/2026/02/06/data-processing-services-saas-and-software-licenses ; https://www.avalara.com/blog/en/north-america/2026/10/texas-comptroller-ends-data-processing-tax-marketplace-fees.html ; https://www.hklaw.com/en/insights/publications/2026/09/about-face-texas-comptroller-signals-willingness-to-walk-back-data

**Other states**
- CA AADC: https://www.hklaw.com/en/insights/publications/2026/03/ninth-circuit-issues-mixed-ruling-on-california-age-appropriate-design-code-act ; https://www.cooley.com/news/insight/2026/2026-03-30-netchoice-v-bonta-ninth-circuit-narrows-injunction-against-californias-ageappropriate-design-code-act ; https://epic.org/ninth-circuit-deals-another-blow-to-big-techs-campaign-for-broad-immunity-from-regulation-allows-parts-of-californias-design-code-to-go-into-effect/

**Education records**
- https://studentprivacy.ed.gov/faq/which-educational-agencies-or-institutions-does-ferpa-apply

**Messaging**
- FCC revoke-all: https://www.burr.com/telephone-consumer-protection-act/the-fcc-delays-effective-date-of-tcpa-revoke-all-rule-until-january-31-2027 ; https://www.manatt.com/insights/newsletters/client-alert/fcc-replaces-revoke-all-rule-and-permits-callers-to-designate-an-exclusive-revocation-method ; https://www.nelsonmullins.com/insights/alerts/fcc-download/all/fcc-adopts-overhaul-of-tcpa-consent-revocation-rules-revoke-all-narrowed-exclusive-opt-out-methods-permitted-and-fraud-alert-exemption-expanded ; https://www.hunton.com/insights/legal/fcc-adopts-clarifying-changes-to-the-tcpa-revoke-all-rule-to-be-effective-30-days-after-publication
- 10DLC: https://support.twilio.com/hc/en-us/articles/11587910480155-A2P-10DLC-Campaign-Vetting-FAQ ; https://learn.microsoft.com/en-us/azure/communication-services/concepts/sms/ten-digit-long-code-guidelines ; https://www.twilio.com/en-us/changelog/a2p-10dlc-campaign-registration-will-require-privacy-policy-and-
- CAN-SPAM (not fetched): https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business

**Payments**
- Stripe: https://docs.stripe.com/connect/manage-risk ; https://stripe.com/resources/more/marketplace-compliance-responsibilities ; https://stripe.com/connect/account-terms
- PCI: https://www.pcisecuritystandards.org/faqs/1588/ ; https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants ; https://www.akamai.com/blog/security/pci-dss-v4-0-1-changes-qualify-saq-a
- 1099-K: https://irs.gov/newsroom/irs-issues-faqs-on-form-1099-k-threshold-under-the-one-big-beautiful-bill-dollar-limit-reverts-to-20000 ; https://www.irs.gov/newsroom/form-1099-k-faqs-general-information
- Card network surcharge/settlement: https://corporate.visa.com/en/sites/visa-perspectives/company-news/visa-statement-mdl-settlement.html ; https://www.paymentsdive.com/news/visa-mastercard-reach-legal-pact-with-merchants/805137/

**Background checks and safety**
- FCRA: https://www.shrm.org/topics-tools/news/talent-acquisition/background-check-disclosure-forms-must-clear-standalone ; https://checkr.com/resources/articles/background-check-legal-requirements
- Safe Sport: https://www.govinfo.gov/link/uscode/36/220541 ; https://www.congress.gov/115/bills/s534/BILLS-115s534es.pdf ; https://www.littleleague.org/player-safety/child-protection-program/safesport-resources-parents/ ; https://MinistrySafe.com/wp-content/uploads/2021/11/New-Legislation-Sexual-Abuse-in-Youth-Sport-2-9-2018.pdf

**AI vendors**
- https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention ; https://www.anthropic.com/legal/commercial-terms ; https://www.deeplearning.ai/the-batch/comparing-openai-and-anthropics-data-retention-policies

**Accessibility**
- https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web ; https://www.reedsmith.com/articles/doj-extends-digital-accessibility-compliance-dates-under-title-ii-of-the-ada/ ; https://www.sog.unc.edu/blogs/coates-canons/deadlines-comply-ada-web-accessibility-requirements-extended-one-year ; https://www.adatitleiii.com/2026/04/doj-extends-ada-title-ii-website-accessibility-deadlines-for-governmental-entities-but-litigation-and-compliance-risks-remain/

**Gaps in this research.** I did not verify the following and they need primary-source checks:
- Statutory text of TDPSA 541.001/541.002.
- The 521 definition of "sensitive personal information."
- Texas calling-hour rules for solicitation.
- US money-transmitter exemptions.
- Stripe's 1099 filing role for connected accounts.
- CCPA minors rules and the Maryland Kids Code.
- Any merits ruling on SB 2420 after June 2026.
- The final effective date of the narrowed FCC revoke-all rule.
- Whether the Texas Comptroller adopted any SaaS-specific tax change.
