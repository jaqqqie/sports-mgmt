# 053 — Onboarding look

**Lane:** quick

## What and why

The signed-out screens now match the approved Sideline360 mockups: welcome/sign-in, create account, the email-code screen, and the Terms and Privacy sheets. Sign-in still sends a 6-digit email code. The new fields and buttons that the backend does not support yet stay on the screens for testers, and they are not saved.

## Done when

- A1. Welcome/sign-in, create account, and the email-code screen use the shared controls (`Screen`, `Text`, `Heading`, `TextField`, `Button`, `SwitchRow`, `CheckboxRow`, `Tappable`, `Icon`, `Sheet`) with the onboarding theme.
- A2. Anton headings are not clipped. Fonts are the files the `expo-font` plugin builds into the app.
- A3. Apple and Google show "Coming soon. Sign in with your email for now." The alerts switch starts off.
- A4. Terms and Privacy open view-only sheets. Closing a sheet does not accept anything. Opening a legal link does not check the create-account box.
- A5. Email code request, verify, and resend still work as they did.

## Out of scope

- Connecting Apple, Google, password, names, phone, alerts, or storing the terms checkbox.
- Final Terms and Privacy wording.
- The sign-in phone-flow hide-keyboard step.

## What changes

- **Screens:** `sign-in`, `create-account`, `code`. Shared controls gain small onboarding variants: `Screen` `header`, `TextField` `ref`/`trailing` and an Android floating label, `Button` `apple`/`google` plus `leading`/`trailing`, `CheckboxRow` `labelContent`.
- **Onboarding pieces with no shared equivalent:** `OnboardingThemeProvider`, `OnboardingFonts` (status bar only), `BrandLogo`, `PasswordField`/`PasswordToggle`, `AppleMark`, `GoogleMark`, `AuthHeader`, `CreateAccountHeader`, `AccountStepper`, `StrengthMeter`, `LegalLinks`, `ShieldMark`, `CodeBoxes`, `LegalSheet`, `legalContent.ts`.
- **Fonts:** `Anton-Regular`, `Inter-Regular`, `Inter-SemiBold`, `Inter-Bold`, embedded by the `expo-font` plugin. Manrope stays for the rest of the app.
- **Images:** `sideline360-logo.png`, `sideline360-logo-white.png`.
- **Colours:** onboarding tokens in `packages/theme/src/onboarding.ts`: background `#F8FAFC`, surface `#FFFFFF`, navy `#081426`, primary `#0069FD`, accent `#0084FF`, text `#0F172A`, heading `#081426`, muted `#475569`, subtle `#64748B`, line `#E2E8F0`, lineStrong `#94A3B8`, fieldBorderIos `#E2E8F0`, fieldBorderAndroid `#94A3B8`, onPrimary `#FFFFFF`, apple `#000000`, onApple `#FFFFFF`, googleText `#1F1F1F`, googleBorder `#CBD5E1`, backIos `#5AA2FF`, strength `#16A34A`, strengthText `#157A3E`, stepIdle `#CBD5E1`, stepIdleText `#64748B`, stepRing `#E0ECFF`, danger `#B3281A`, codeBorder `#CBD5E1`, shieldRing `#EAF2FF`, noteBg `#F1F5F9`, mailBorder `#BFD6FF`, amberBg `#FFF7E6`, amberBorder `#E0A526`, amberText `#8A5A00`, grab `#CBD5E1`, closeBg `#EEF2F7`, closeIcon `#334155`, dim `#08142680`, googleRed `#EA4335`, googleBlue `#4285F4`, googleYellow `#FBBC05`, googleGreen `#34A853`.
- **Not connected yet:** password on sign-in; Forgot password; Continue with Apple; Sign in with Google; first name, last name, mobile phone and password on create account; the SMS/Push alerts switch. The terms checkbox only gates the local submit. Legal sheet text is a placeholder.

## Open questions

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Shared-component reuse, tester wording, alerts default off, runtime font load removed, unused mark deleted.

### Changed after approval

### Deferred

- Sign-in phone flows fail at the hide-keyboard step in `e2e/flows/_lib/enter-email.yaml`. Owner will fix that on this branch.
