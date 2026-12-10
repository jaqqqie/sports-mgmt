# Flow checks and screenshots before the PR check (2026-12-10)

## At-risk flows (light iPhone 15, this branch's build)

All 10 passed on the first attempt: admin-seasons-us1-03-status-order, admin-us2-01-invite-coadmin,
chat-012-us3-mention-muted, reg-009-us1-open-register, reg-009-us3-withdraw-close, sched-011-nav-01-urgent-notice,
sched-011-us3-change-cancel-delete, sched-011-us4-head-coach, us2-01-invite-share, us2-07-revoke. They cover the
status ids (org-season-status, registration-status, notice-urgent, chat-row-muted, event-cancelled) and the invite
rows whose visible subtitle became a status label ("Invited, pending" still matches through the row's label).

## Largest text on the iPhone SE (xxxl-se)

- a11y-01-tour: passed. Kids, child, Activity, Account screenshots reviewed: rows capped at 2x, nothing cut off.
- a11y-03-seasons-tour: stopped at step 26 (scroll to `org-seasons-archived-row`), after the org card. Already open as
  release blocker 16 (on main it stopped earlier, at `org-season-new`). Org card screenshot: the "Current" label sits
  under the season's text, readable.
- chat-012-a11y: stopped scrolling to another member's post in the room. Already open as release blocker 28 (one post
  taller than the post list); the chat redo is slice d. Chat list screenshot: row capped, readable.
