# Quickstart: checking 015 by hand

Prerequisites: `nvm use && pnpm install`. Docker running.

1. `pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta`
2. `pnpm --filter @sm/api dev` (API on :8787).
3. Seed a family with two children on three teams in two orgs and events today, tomorrow and next week, one cancelled and one changed. Use the stage-4 integration fixture (`apps/api/test/integration/family-events.test.ts` builds it; its seed helper prints the guardian's email).
4. `pnpm --filter @sm/mobile ios` and sign in as that guardian (the code comes from Mailpit, http://127.0.0.1:54324).

Expected:
- The app opens on **Home**. The banner shows today's events in start order and swipes between them, with dots. Next up shows the next two. Chat shows if the guardian is in a room.
- Tap a card: the event page opens. Back returns to Home with focus on that card.
- **Full schedule** opens the Schedule tab: days in order, cancelled and changed rows labelled, siblings' shared event once ("Ava and Ben").
- The avatar opens Account and the bell opens Activity. Back from either returns to Home.
- Sign in as a coach who is also an admin. **Manage** shows My teams with no check. "Organizations and leagues" asks for the two-step check, then shows today's Admin list.
- Settings › Accessibility › Larger Text at the maximum, on an iPhone SE simulator: five tab labels and the banner cards are readable, with nothing cut off.

Automated checks: `scripts/verify --quick` while building; `scripts/verify --flows home-015-,manage-015-` for the new journeys; `scripts/verify` (the PR check) at stage 6.
