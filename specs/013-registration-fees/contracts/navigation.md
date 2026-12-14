# Contracts: 013 links, routes, navigation and focus

**Date**: 2026-12-13 | **Plan**: [../plan.md](../plan.md) | **API**: [api.md](api.md)

Every Back bar reads "Back" (`headerBackTitle`). Opening focus uses `useFocusWhenReady`; return focus uses `rememberOpener`/`useReturnFocus`, as 012 and 020. Sheets are in-screen components (no route), as 012's chat sheets.

## 1. New link kinds (`packages/contracts/src/links.ts`, Contracts lane)

```ts
export type InternalRoute =
  | …existing kinds…
  /** 013: back from Stripe's hosted onboarding (research R7). Only the custom-scheme form: the https return page 302s to it. */
  | { kind: "stripe_return"; orgId: string; seasonId: string; result: "done" | "refresh"; path: string }
  /** 013: Stripe's 3-D Secure return to the app (`returnURL` of the payment sheet). Not a navigation: see §2. */
  | { kind: "payment_redirect"; path: null };
```

`parseIncomingUrl` additions (scheme form only, `{appScheme}://…`; on the https host these paths fall to `home`, as any other path):
- `/stripe-return` with `o` and `s` UUIDs (query or fragment, `readParam`) and `r` in `done|refresh` (default `done`) → `{ kind: "stripe_return", orgId, seasonId, result, path: "/admin/{orgId}/seasons/{seasonId}?focus=fees" }`; anything else → `unknown`.
- `/stripe-redirect` (any query) → `{ kind: "payment_redirect", path: null }`.

`toInternalPath` returns `"/"` for `unknown`, `route.path` otherwise; for `payment_redirect` it is **not called** (below).

No new path is added to the AASA file or Android intent filters: `/stripe/return` and `/stripe/refresh` must load in the browser so their 302 reaches the auth session (research R7).

## 2. `apps/mobile/src/app/+native-intent.tsx` (Mobile-A, M12: the plan's lane table owns it there)

Before `parseIncomingUrl`'s result is turned into a path:
- `payment_redirect`: hand the URL to the Stripe SDK (`handleURLCallback(url)` from `@stripe/stripe-react-native`, through `features/fees/paymentSheet`'s exported `handlePaymentRedirect(url)`) and leave the current screen in place. **[PENDING SPIKE]**: what `redirectSystemPath` must return so Expo Router doesn't navigate (the current path, or `null`), and whether the SDK already consumed the URL. The pay step must still be on top after a 3-D Secure challenge (live smoke test step).
- `stripe_return`: return `path`. On iOS this happens only on a cold start (the auth session catches the URL while the app runs); on Android Custom Tabs deliver it to the app.

`+native-intent.tsx` imports nothing from the Stripe SDK directly (the alias keeps the e2e build's fake in place, research R16).

## 3. Routes (new files)

| Route file | Params | Screen |
|---|---|---|
| `apps/mobile/src/app/(tabs)/kids/[childId]/pay.tsx` | `childId`, `registrationId`, `from` = `register` \| `child` | the pay step (`features/fees/PayStep.tsx`) |
| `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index.tsx` | `orgId`, `seasonId` | the Payments page (`features/fees/PaymentsPage.tsx`) |
| `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId].tsx` | + `registrationId` | the payment page (`features/fees/PaymentPage.tsx`) |

Changed: `…/seasons/[seasonId]/index.tsx` reads a `focus=fees` param (scroll to the Fees card, focus its heading, then `router.setParams({ focus: "" })` so a later Back doesn't repeat it).

## 4. Navigation and focus (spec contract, mapped to routes)

| View (route) | Opened by a tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| **Pay step** `kids/[childId]/pay?from=register` | `RegisterForm` after success, when the link page's `fee` is non-null and `cardPayments` is true: `dismissTo("/(tabs)/kids")`, `push(child?registered=R)`, `push(pay?registrationId=R&from=register)`. Focus: heading "Leo is signed up for Fall 2027" | **Back** or **Pay later** (`router.back()`) → child page, focus on the after-Register card (`child-registered-banner`) | not a link target |
| **Pay step** `…?from=child` | the row's **Pay $150** (`rememberOpener` on it). Focus: heading "Pay Leo's Fall 2027 fee" | Back → child page, focus on the row's **Pay $150**; after "Paid. Thank you." → **Done** (`router.back()`) → focus on that row's status line (`child-season-fee-{registrationId}`) | not a link target |
| **Stripe payment sheet** (Stripe's, over the pay step) | **Pay $150** | closing it: focus on **Pay $150** (cancel, decline) or on the result line ("Confirming…", "Paid. Thank you.", "Payment sent …") | — |
| **Season page** Fees card (existing route) | as today; the card's buttons `rememberOpener` | Back from the Payments page → focus on **Who has paid**; Set fee sheet closed → **Set fee** / **Change fee** | `stripe_return` link → `/admin/{o}/seasons/{s}?focus=fees`: scrolled to the Fees card, focus on its heading "Fees"; AdminGate's MFA check as today's admin pages; an unknown or inaccessible season → today's admin fallback (`handleGone` / the org's lost-access behaviour) |
| **In-app browser** (Stripe onboarding) | **Connect Stripe** / **Finish Stripe setup**: `openAuthSessionAsync(url, "sportsmgmt://stripe-return", { preferEphemeralSession: true })` | its Done, or the return page: the season page stays (no navigation); sync + refetch; focus on **Connect Stripe** / **Finish Stripe setup**, or on "Connected" once connected; `r=refresh` → one automatic reopen with a fresh link | — |
| **Set fee** (sheet `SetFeeSheet`) | focus on the fee field's label "Season fee" | Save or Cancel → focus on **Set fee** / **Change fee** | not a link target |
| **Payments page** `…/payments` | focus on heading "Fall 2027 payments"; scroll at top; **Unpaid** selected | Back from a payment page → same filter (kept in the screen's state), focus on that row (`rememberOpener`) | not a link target |
| **Payment page** `…/payments/[registrationId]` | focus on the child's name heading | Back from the Mark paid sheet → focus on the status line | not a link target |
| **Mark paid** (sheet `MarkPaidSheet`) | focus on its heading "Mark as paid" | **Mark paid** or **Cancel** → focus on the status line; Undo mark paid (no sheet, a confirm dialog as 009's Withdraw) → focus on the status line | — |

Leaving controls, from every page above:
- a **tab** goes to that tab as left (015); re-pressing the current tab returns to its root as today (Kids root from the pay step; Manage/Admin root from the Payments and payment pages);
- **lost access**: a 404 from `GET …/fees`, `…/payments` or `…/payments/{id}` (the fees permission was taken away) → the admin stack's lost-access handling (`useAdminFailure` → `handleGone`), as 004–012's admin pages; a 403 `mfa_required` → AdminGate's MFA check; in the pay step, a 404 from the start route or the child's registrations (the child was removed from me) → 018's child-gone handling (`dismissTo("/(tabs)/kids")` with its sentence); a 410 (registration ended) → back to the child page, which no longer lists it.

## 5. Navigation-stack tests (`apps/mobile/test/screens/fees-stack.test.tsx`, with `test/stack-sim.ts`)

1. Register with a fee and card payments: `[/kids, /kids/sign-up?c=X, /kids/sign-up/C?c=X]` → `dismissTo(/kids)`, `push(/kids/C?registered=R)`, `push(/kids/C/pay?registrationId=R&from=register)` → `[/kids, /kids/C?registered=R, /kids/C/pay…]`.
2. Then **Pay later** → `[/kids, /kids/C?registered=R]`; the focus target is `child-registered-banner`.
3. Register with no fee, or `cardPayments: false` → `[/kids, /kids/C?registered=R]` (as 009; no pay push).
4. From the child page: `[/kids, /kids/C]` → Pay → `[/kids, /kids/C, /kids/C/pay?…&from=child]`; **Done** after Paid → `[/kids, /kids/C]`; focus target the row's status line.
5. "Payment sent …" path → `[/kids, /kids/C]`.
6. Pay step, 404 (child gone) → `[/kids]`, the sentence announced.
7. Admin: `[/admin, /admin/O, /admin/O/seasons/S]` → Who has paid → `[…, /admin/O/seasons/S/payments]` → row → `[…, /payments, /payments/R]` → Back → `[…, /payments]`; the focus target is row R.
8. Set fee, Mark paid and the Undo dialog don't change the stack.
9. `stripe_return` cold start: `/admin/O/seasons/S?focus=fees` as the initial URL → the admin stack is today's for a fresh admin page (stage 4 reads `(tabs)/admin/_layout.tsx`'s `initialRouteName` and writes the expected stack from it); Back → the Admin/Manage root.
10. `stripe_return` while the season page is on top (Android delivery) → the stack ends with **one** season page (same route name), not two.
11. Payments page 404 → today's admin lost-access result (as `admin-seasons-nav-02-removed-while-open`'s stack test).
12. Pay step, re-press the **Kids** tab (`from=register` and `from=child`) → `[/kids]`; switching to another tab and back keeps `[/kids, /kids/C, /kids/C/pay…]` (015).
13. Pay step, 410 from the start route (the registration ended) → `[/kids, /kids/C]`; the row is gone from the child page.
14. Payment page, re-press the **Manage/Admin** tab → the tab's root; from the Payments page the same.
15. Payment page 404 (fees permission taken away while it was open) → today's admin lost-access result, the same as case 11 (not a stack of two error pages).
16. Payment page 403 `mfa_required` → AdminGate's MFA check over the same stack; after the check the payment page is still on top.
17. The in-app browser (onboarding) closes with each result (`r=done`, `r=refresh` then the reopen, `cancel`, `dismiss`) → the stack is unchanged (`[…, /admin/O/seasons/S]`); the focus target is **Connect Stripe**, **Finish Stripe setup** or "Connected" by the refetched state.
18. Mark paid sheet → **Mark paid**, and the Undo dialog → **Undo mark paid**: the stack is unchanged and the focus target is `payment-status`; Set fee sheet → Save and → Cancel: unchanged, focus on `fees-set`.

Cases 1–6, 12 and 13 are `fees-stack.test.tsx` (Mobile-A, tasks T037); 7–11 and 14–18 are `fees-admin-stack.test.tsx` (Mobile-B, T038). The screen tests also assert each focus target (T031 pay step incl. 410/404, T036 Payments and payment pages incl. 404/403).

## 6. Test ids (shared by component tests and flows; Mobile lanes own them)

`signup-fee-card`, `signup-fee-amount`, `signup-fee-line`;
`pay-step`, `pay-step-heading`, `pay-step-division`, `pay-step-fee`, `pay-step-pay`, `pay-step-later`, `pay-step-result`, `pay-step-done`, `pay-step-error`;
`child-season-fee-{registrationId}` (status label + line), `child-season-pay-{registrationId}`;
`fees-card`, `fees-heading`, `fees-connect`, `fees-finish-setup`, `fees-connected`, `fees-amount`, `fees-count`, `fees-who-paid`, `fees-set`, `fees-server-off`;
`set-fee-sheet`, `set-fee-input`, `set-fee-save`, `set-fee-cancel`, `set-fee-error`;
`payments-heading`, `payments-summary`, `payments-filter-unpaid|paid|refunded`, `payments-row-{registrationId}`, `payments-empty`;
`payment-heading`, `payment-status`, `payment-twice`, `payment-history-item`, `payment-mark`, `payment-undo`, `payment-undo-confirm`;
`mark-paid-sheet`, `mark-paid-cash`, `mark-paid-cheque`, `mark-paid-note`, `mark-paid-submit`, `mark-paid-cancel`;
e2e fake sheet: `fake-sheet`, `fake-sheet-pay`, `fake-sheet-decline`, `fake-sheet-cancel`.
