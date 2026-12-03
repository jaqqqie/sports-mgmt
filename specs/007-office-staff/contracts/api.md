# API contract: Office staff (registrar and treasurer)

This changes `specs/006-staff-roles/contracts/api.md`; everything not named is unchanged. Schemas are in `packages/contracts/src/api/*.ts`, and each change is additive or noted.

## 1. Changed schemas

```ts
// account.ts: MeResponse
admin: z.object({
  orgCount: z.number().int().min(0),
  /** 007: I hold an active membership in an admin role (one that can manage staff) in some org. Admin updates go only to these. */
  receivesUpdates: z.boolean(),
}),
teams: z.object({
  count: z.number().int().min(0),
  /** 007: orgs where I hold an active NON-ADMIN role (team or org-wide). Was: team-scoped roles only. Drives Account's Staff notices toggle. */
  memberOrgCount: z.number().int().min(0),
}),

// staff.ts: StaffMember
memberships: z.array(z.object({
  membershipId: Uuid,
  roleKey: z.string(),
  since: IsoDateTime,
  /** 007: null unless the role needs MFA and the caller holds admin_mfa.manage in the org. */
  secondStep: z.enum(["set_up", "not_set_up"]).nullable(),
})),
can: z.object({
  /** staff.manage && at least one non-admin membership (006). */
  removeFromStaff: z.boolean(),
  /** 007: staff.manage && at least two non-admin memberships: each role card shows Remove as <role>. */
  removeRole: z.boolean(),
  /** 007, only if Q1 is approved: admin_mfa.manage && not me && some membership's secondStep === "set_up". */
  resetSecondStep: z.boolean(),
}),

// staff.ts: new request
export const RemovePersonFromStaffRequest = z.object({
  expectedMembershipIds: z.array(Uuid).min(1).max(20),
  expectedAssignmentIds: z.array(Uuid).max(200),
});

// admin.ts: AdminInvitePreview.role (the accept screen)
role: z.object({ key: z.string(), label: z.string(), description: z.string(), needsMfa: z.boolean(),
                 isAdmin: z.boolean(), scope: z.enum(["org", "team"]) }),   // 007: + description, + scope

// notices.ts / push.ts: NoticeKind
+ "staff_role_removed"

// admin.ts: OrgActivity action list
+ "staff.role_removed"
```

`AdminInvitePreview.role.description` is the role definition's description (data). FR-007 shows it on the accept screen.

## 2. Endpoints

| Route | Permission | Request | Success | Errors |
|---|---|---|---|---|
| `POST /v1/admin/orgs/{orgId}/memberships/{membershipId}/remove-from-staff` (006, **now Remove as**) | `staff.manage` | `RemoveFromStaffRequest` (006) | `204` | `410` (membership not active), `409 not_eligible_target` (admin role), `409 edit_conflict` (assignments changed) |
| `POST /v1/admin/orgs/{orgId}/people/{adultId}/remove-from-staff` (**new**) | `staff.manage` | `RemovePersonFromStaffRequest` | `204` | `410` (no non-admin membership), `409 edit_conflict` (memberships or assignments changed), `404` (unknown org or permission not held), `403 mfa_required` |
| `POST /v1/admin/orgs/{orgId}/admins/{membershipId}/reset-mfa` (002) | `admin_mfa.manage` | none | `204` | unchanged. The app also calls it for a registrar or treasurer membership, only if Q1 is approved |
| `GET /v1/admin/orgs/{orgId}/people/{adultId}` (006) | `staff.read` | none | `200 StaffMember` (§1) | unchanged |
| `GET /v1/me` (001/006) | signed in | none | `200 MeResponse` (§1) | unchanged |
| `POST /v1/admin-invites/lookup` (002/006) | invitee | none | `200 AdminInvitePreview` (§1) | unchanged |

For both removals, on `409 edit_conflict` the body's `error.conflict` carries `changedBy` and `changedAt` (ADR 0014). `current` is omitted, and the app refetches the person (006).

No route names a role. The registrar's and treasurer's reads are 004/005's `GET …/seasons…` routes under `season_setup.read`, unchanged.

## 3. Wording (shared `packages/domain` and app `wording.ts`)

| Where | Text |
|---|---|
| Staff page, org-wide role row | "Also a coach" · "Also a coach · also an admin" · "also an admin" capitalised when alone ("Also an admin") · else the role label ("Treasurer") |
| Staff page, team role row with org-wide roles | "Assistant, K–2nd Navy · also registrar" |
| Staff member page, role card heading | the role's label ("Registrar", "Coach") |
| Role card, second step | "Second sign-in step set up" / "Second sign-in step not set up yet" |
| Remove as button | "Remove as registrar" (`Remove as ${lower(label)}`) |
| Remove as confirm, org-wide | title "Remove Priya Natarajan as registrar?", message "Priya Natarajan stays a coach." (the remaining non-admin labels: "stays a coach", "stays a coach and a treasurer") |
| Remove as confirm, team role | message "Priya Natarajan comes off K–2nd Navy and stays a registrar." |
| Remove as done | "Removed Priya Natarajan as registrar." |
| Remove from staff confirm, several roles | "Remove Priya Natarajan from staff?" / "Priya Natarajan comes off K–2nd Navy and stops being a registrar." (teams first, then org-wide roles: "stops being a registrar and a treasurer"). One role: 006's text |
| Removal 410 | "Priya Natarajan is no longer a registrar." / "Priya Natarajan is no longer on staff." |
| Invite step 2 title, org-wide | `Invite ${withArticle(lower(label))}` ("Invite a registrar") |
| Accept screen, org-wide non-admin | "Dana invited you to join Boerne Youth Chargers (HCYFL)." (the inviter's first name, as 002/006 and the lookup carry) then the plain line "Registrar: <description>" (one Text, no bold, so it reads cleanly to screen readers) then, when `needsMfa`, "This role needs a second sign-in step. After an admin confirms you, you'll set it up on this phone." |
| Alerts prompt after Accept, org-wide (`push.staff_notices.invite_org.v1`) | title "Want a heads-up when an admin confirms you?", body "We'll tell you on this phone when an admin confirms you or removes you. Alerts never include names. You can turn them off in Account." |
| Notices | data-model §5 |
| Activity | data-model §5 |

## 4. App calls

```ts
staffApi.removeRole(orgId, membershipId, expectedAssignmentIds)                    // 006 removeFromStaff, renamed
staffApi.removePersonFromStaff(orgId, adultId, { expectedMembershipIds, expectedAssignmentIds })
adminApi.resetMfa(orgId, membershipId)                                              // 002, reused (Q1)
```

## 5. Unchanged on purpose

- **Share text:** "Dana invited you to be a registrar on [App name]. Open this link on your phone: …" (R10).
- **`OrgDetail` and `StaffSummary`:** the Staff row stays the coach summary.
- **`SeasonDetail`, `DivisionDetail`, `TeamDetail`:** `can.*` already reflect `season_setup.manage`, and `staff` is already null without `staff.read`.

## 6. Built beyond §1 (recorded 2026-12-03, converge T051 and review fixes)

- **`AdminInviteLookupResponse`:** the `already_admin` variant carries an optional `role: {key, label, isAdmin}`. The app says "You're already a registrar of this organization" (stage-4 gap 3).
- **`NoticeParams`:** `roleLabel` may be `null` (Remove from staff); `needsMfa?: boolean` (org-wide `staff_confirmed`); `scope?: "org" | "team"` (T061); `actorElsewhere?: boolean`, with `actorName` absent (T059).
- **`OrgActivityItem`:**
  - `staff.roles?: {key, label, scope}[]` and `staff.teams[].roleKey?` (multi-role removals);
  - `actor` gains `{ kind: "elsewhere" }` (T059).
- **`ApiError.conflict`:** `current` is optional in the error envelope only; `EditConflict` keeps it required for 004/005/006. The removal routes send `{changedBy, changedAt}`.
