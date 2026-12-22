/**
 * Runner plans for the 012 flows (team chat). Same cast as the spec's example world (spec "User Scenarios"): Boerne Youth Chargers, Fall 2027, 3rd–4th Navy with head coach Luis Ortega,
 * assistant Kendra Price and guardians Rob and Tanya Brooks (Ella), Carlos Garza (Mateo). Ida (harness, admin) seeds and acts through the admin API; Hal Admin is the admin on a
 * phone (a co-admin). Whoever is on the phone is `EMAIL` (the second person `EMAIL2`), and every persona the runner mints a session
 * link for is a direct value of `c.s` (run.ts finds it by address): Rob is `c.s.alice`, Luis or Kendra `c.s.coach`, Hal `c.s.hal`; everyone else is in `c.s.people`.
 * Harness-side chat pushes: the e2e API runs `PUSH_SENDER=fake` in its own process, which keeps no log a runner can read, so "the fake sender's log" is read as the `app.push_outbox` rows of the
 * post (`Harness.chatOutbox`): a row ends `sent` only when the dispatcher passed every rule at send (membership, Mute, presence, consent) and the fake sender took it. Harness personas get a
 * registration and the consent of their place (`Harness.registerChatPush`); the simulator's own installation is not involved.
 * Written and validated statically; NOT run (the screens do not exist yet; release blocker 28(a)).
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { chargers, count, dobForAge, openAsIda, registerAs, season } from "./plans-009.ts";

const TH = "3rd–4th";
const NAVY = `${TH} Navy`;
const GOLD = `${TH} Gold`;
const FALL = "Fall 2027";
const SPRING = "Spring 2028";
const BUNDLE_ID = "com.example.sportsmgmt.e2e";

const seasonId = (c: Ctx, name = FALL) => c.s.seasons[name] as string;
const team = (c: Ctx, name: string) => c.s.teams[name] as string;
const person = (c: Ctx, key: string) => c.s.people[key] as Persona;

// ---------- the world ----------

interface World {
  today: string;
  codes: Record<string, string>;
}

/**
 * Org Chargers (Hal EMAIL, Ida harness), `FALL` (starts tomorrow, registration open) with the four grade divisions and the teams 3rd–4th Navy and Gold. With `spring`, a second season
 * (starts in 120 days) with its own 3rd–4th Navy, so a guardian can have one active and one archived room.
 */
async function world(c: Ctx, opts: { spring?: boolean } = {}): Promise<World> {
  const today = await chargers(c);
  c.s.teams = {};
  c.s.people = {};
  const codes: Record<string, string> = {};
  const seasons: [string, number][] = [[FALL, 1]];
  if (opts.spring) seasons.push([SPRING, 120]);
  for (const [name, startIn] of seasons) {
    await season(c, today, name, startIn);
    codes[name] = (await openAsIda(c, name)).code;
    const div = c.s.divisions[`${name}:${TH}`] as string;
    // the key in c.s.teams is the name for Fall and "<season>:<name>" for Spring (the same team name may recur in another season)
    const entries: [string, string][] =
      name === FALL
        ? [
            [NAVY, NAVY],
            [GOLD, GOLD],
          ]
        : [[`${SPRING}:${NAVY}`, NAVY]];
    for (const [key, n] of entries)
      c.s.teams[key] = (await c.h.addTeam(c.s.ida, c.s.orgId, seasonId(c, name), div, n)).id;
  }
  return { today, codes };
}

/** A child of `owner`, registered for `seasonName` through its code and put on `teamName` by Ida (010). */
async function kid(
  c: Ctx,
  w: World,
  owner: Persona,
  first: string,
  last: string,
  teamName: string,
  seasonName = FALL,
): Promise<string> {
  const start = addDays(w.today, seasonName === FALL ? 1 : 120);
  const child = await c.h.createChild(owner, { first, last }, dobForAge(addDays(start, 30), 8));
  const regId = await registerAs(
    owner,
    w.codes[seasonName] as string,
    child.id,
    "3",
    c.s.divisions[`${seasonName}:${TH}`] as string,
  );
  const base = `/v1/admin/orgs/${c.s.orgId}/seasons/${seasonId(c, seasonName)}`;
  const g = await c.s.ida.get<{ version: number }>(`${base}/registrations/${regId}`);
  assert(g.status === 200, `registration read answered ${g.status}`);
  const r = await c.s.ida.post(`${base}/registrations/${regId}/team`, {
    expectedVersion: g.body.version,
    teamId: team(c, teamName),
  });
  assert(r.status === 200, `set team answered ${r.status}`);
  return child.id;
}

/** A coach of `teamName` (harness persona, invited, accepted and confirmed through the API) with a registered chat phone, kept in `c.s.people[key]`. */
async function coach(
  c: Ctx,
  key: string,
  name: { first: string; last: string },
  teamName: string,
  position: "head" | "assistant",
  push = false,
): Promise<Persona> {
  const p = await c.h.adult(c.h.email(key), name);
  await c.h.addCoach(c.s.orgId, c.s.ida, p, { teamId: team(c, teamName), position });
  c.s.people[key] = p;
  if (push) await c.h.registerChatPush(p, "staff_notices");
  return p;
}

const ROB = { first: "Rob", last: "Brooks" };
const TANYA = { first: "Tanya", last: "Brooks" };
const CARLOS = { first: "Carlos", last: "Garza" };

/**
 * Rob (`c.s.alice`; EMAIL unless `onPhone` says otherwise), guardian of Ella Brooks on `teamName`, with Tanya (c.s.bob, harness) a guardian of Ella too, and Carlos Garza (harness,
 * `c.s.people.carlos`) guardian of Mateo on the same team. Returns Ella's id.
 */
async function families(c: Ctx, w: World, teamName = NAVY, withPush = false): Promise<string> {
  const rob = await c.h.adult(c.h.email("rob"), ROB);
  c.s.alice = rob;
  const tanya = await c.h.adult(c.h.email("tanya"), TANYA);
  c.s.bob = tanya;
  const carlos = await c.h.adult(c.h.email("carlos"), CARLOS);
  c.s.people.carlos = carlos;
  const ella = await kid(c, w, rob, "Ella", "Brooks", teamName);
  await c.h.addGuardian(rob, ella, tanya, "mother");
  await kid(c, w, carlos, "Mateo", "Garza", teamName);
  if (withPush) await c.h.registerChatPush(rob, "guardian_notices");
  return ella;
}

// ---------- reads ----------

interface Notice {
  id: string;
  kind: string;
}
async function notices(p: Persona): Promise<Notice[]> {
  const r = await p.get<{ items: Notice[]; pinned?: Notice[] }>("/v1/notices?limit=50");
  assert(r.status === 200, `notices answered ${r.status}`);
  return [...(r.body.pinned ?? []), ...r.body.items];
}
interface PostRow {
  id: string;
  text: string | null;
  removed: boolean;
  edited: boolean;
  version: number;
  quote: { postId?: string; id?: string } | null;
  mentions: { adultId: string }[];
  can: { edit: boolean; remove: boolean; report: boolean; react: boolean };
}
/** The newest page of a room as `p` reads it (`GET /v1/chat/rooms/{teamId}/posts?anchor=latest`; a page is 50, far more than any flow posts). */
async function posts(p: Persona, teamId: string): Promise<PostRow[]> {
  const r = await p.get<{ posts: PostRow[] }>(`/v1/chat/rooms/${teamId}/posts?anchor=latest`);
  assert(r.status === 200, `room posts answered ${r.status}`);
  return r.body.posts;
}
const audit = (c: Ctx, action: string, name = FALL) =>
  count(c, "select count(*)::text as n from audit.entry where action = $1 and season_id = $2", [
    action,
    seasonId(c, name),
  ]);

const adultId = async (c: Ctx, p: Persona) => (await c.h.adultByEmail(p.email)) as string;

/** A post of about `n` characters of ordinary words (so it wraps like text), exactly `n` long. */
function words(n: number): string {
  const unit = "Please bring water, cleats and a clean jersey to every practice. ";
  return unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
}

export const PLANS_012: Record<string, Plan> = {
  // US1, SC-002: Luis (EMAIL, phone) posts; Rob (EMAIL2, same phone) sees the badge, the divider, swipes to reply; Luis's open room then shows the reply and Kendra's next post without leaving it.
  "chat-012-us1-post-and-reply": {
    seed: async (c) => {
      const w = await world(c);
      const luis = await coach(c, "luis", { first: "Luis", last: "Ortega" }, NAVY, "head");
      c.s.coach = luis;
      c.env.EMAIL = luis.email;
      await coach(c, "kendra", { first: "Kendra", last: "Price" }, NAVY, "assistant");
      await families(c, w);
      c.env.EMAIL2 = c.s.alice.email;
      c.env.NAVY_ID = team(c, NAVY);
    },
    checks: [
      // Luis's post is stored once; Rob (c.s.alice) has exactly one unread post (the tab's badge, SC-002).
      async (c) => {
        const mine = (await posts(c.s.coach, team(c, NAVY))).filter(
          (p) => p.text === "Thursday's practice moves to Field 4",
        );
        assert(mine.length === 1, `Luis's post is in the room once (found ${mine.length})`);
        c.env.POST_ID = (mine[0] as PostRow).id;
        const b = await c.s.alice.get<{ showTab: boolean; unread: number }>("/v1/chat/badge");
        assert(b.status === 200 && b.body.showTab && b.body.unread === 1, "Rob's badge shows 1");
      },
      // Rob's reply is in the room, quoting Luis's post, and the badge is back to 0 for him (he read the room).
      async (c) => {
        const reply = (await posts(c.s.alice, team(c, NAVY))).find(
          (p) => p.text === "Thanks Coach!",
        );
        assert(reply !== undefined, "Rob's reply is in the room");
        const q = reply.quote;
        assert((q?.postId ?? q?.id) === c.env.POST_ID, "the reply quotes Luis's post");
        const b = await c.s.alice.get<{ unread: number }>("/v1/chat/badge");
        assert(b.status === 200 && b.body.unread === 0, "Rob read the room");
      },
      // Kendra posts while Luis's room is open on the phone: it must appear without leaving the room (SC-002).
      async (c) => {
        await c.h.chatPost(person(c, "kendra"), team(c, NAVY), "See you Thursday at 5");
      },
    ],
  },

  // US6: Rob (EMAIL, phone) reports Carlos's edited post with a note; Hal (EMAIL2, same phone) reads the report from Activity, removes the post and closes it.
  "chat-012-us6-report": {
    seed: async (c) => {
      const w = await world(c);
      await coach(c, "luis", { first: "Luis", last: "Ortega" }, NAVY, "head");
      await families(c, w);
      c.env.EMAIL = c.s.alice.email;
      c.env.EMAIL2 = c.s.hal.email;
      const carlos = person(c, "carlos");
      const post = await c.h.chatPost(
        carlos,
        team(c, NAVY),
        "Does anyone have Ella's mom's number? It's 555-0100",
      );
      await c.h.chatEdit(
        carlos,
        post.id,
        "Does anyone have the Brooks family's number?",
        post.version,
      );
      c.env.REPORTED_POST = post.id;
    },
    checks: [
      // Rob's report exists; Hal got the notice (the sender, Carlos, and the reporter did not); the post is as it was.
      async (c) => {
        const hal = await notices(c.s.hal);
        const n = hal.filter((x) => x.kind === "admin_chat_post_reported");
        assert(n.length === 1, `Hal has one report notice (got ${n.length})`);
        c.env.REPORT_NOTICE = (n[0] as Notice).id;
        assert((await audit(c, "chat_report.made")) === 1, "one chat_report.made entry");
        for (const [who, p] of [
          ["Carlos", person(c, "carlos")],
          ["Rob", c.s.alice],
        ] as const)
          assert(
            !(await notices(p)).some((x) => x.kind === "admin_chat_post_reported"),
            `${who} got no admin report notice`,
          );
        const post = (await posts(c.s.alice, team(c, NAVY))).find(
          (p) => p.id === c.env.REPORTED_POST,
        );
        assert(post?.removed === false, "the reported post stays as it was");
      },
      // removed and closed: one audit entry each (US6-5), Rob got the closed notice, and no one but admins reads the report (US6-4).
      async (c) => {
        assert((await audit(c, "chat_post.removed")) === 1, "one chat_post.removed entry");
        assert((await audit(c, "chat_report.closed")) === 1, "one chat_report.closed entry");
        const rob = await notices(c.s.alice);
        assert(
          rob.some((x) => x.kind === "chat_report_closed"),
          "Rob got the closed notice",
        );
        const post = (await posts(c.s.alice, team(c, NAVY))).find(
          (p) => p.id === c.env.REPORTED_POST,
        );
        assert(post?.removed === true, "the reported post is removed");
        const reportId = (
          await c.h.sql<{ id: string }>(
            "select chat_report_id::text as id from app.notice where id = $1::uuid",
            [c.env.REPORT_NOTICE],
          )
        )[0]?.id;
        assert(reportId !== undefined && reportId !== null, "the report notice names its report");
        const r = await c.s.alice.get(`/v1/admin/orgs/${c.s.orgId}/chat-reports/${reportId}`);
        assert(
          r.status === 404 || r.status === 410,
          `a guardian cannot read a report (${r.status})`,
        );
      },
    ],
  },

  // nav-01: Rob (EMAIL, phone) is on Kids with the app in the background; a chat push for Luis's second post (of three) arrives and is tapped.
  "chat-012-nav-01-push-opens-room": {
    seed: async (c) => {
      const w = await world(c);
      const luis = await coach(c, "luis", { first: "Luis", last: "Ortega" }, NAVY, "head");
      await families(c, w);
      c.env.EMAIL = c.s.alice.email;
      const t = team(c, NAVY);
      await c.h.chatPost(luis, t, "Welcome to the Navy chat");
      c.env.POST_ID = (await c.h.chatPost(luis, t, "Thursday's practice moves to Field 4")).id;
      await c.h.chatPost(luis, t, "Snacks are covered this week");
    },
    checks: [
      // delivers e2e/payloads/push-chat.apns with this post's id to the simulator, as the dispatcher's Expo message would arrive (ADR 0008 amendment: `{ v: 1, chatPostId }` under `body`)
      async (c) => {
        const file = join(mkdtempSync(join(tmpdir(), "chat-push-")), "push-chat.apns");
        const payload = readFileSync(
          new URL("../payloads/push-chat.apns", import.meta.url),
          "utf8",
        );
        writeFileSync(
          file,
          payload.replace("00000000-0000-4000-8000-000000000000", c.env.POST_ID as string),
        );
        const r = spawnSync("xcrun", ["simctl", "push", c.udid, BUNDLE_ID, file], {
          encoding: "utf8",
        });
        assert(r.status === 0, "xcrun simctl push delivered the chat payload");
      },
    ],
  },

  // a11y: Luis (EMAIL, phone) in the room, the composer near 1,000 characters, the menu and room info, in dark mode (iPhone 15) and at the largest text (iPhone SE).
  "chat-012-a11y": {
    seed: async (c) => {
      const w = await world(c);
      const luis = await coach(c, "luis", { first: "Luis", last: "Ortega" }, NAVY, "head");
      c.s.coach = luis;
      c.env.EMAIL = luis.email;
      const kendra = await coach(
        c,
        "kendra",
        { first: "Kendra", last: "Price" },
        NAVY,
        "assistant",
      );
      await families(c, w);
      const t = team(c, NAVY);
      const first = await c.h.chatPost(c.s.alice, t, "Do they need cleats or are turf shoes ok?");
      const edited = await c.h.chatPost(person(c, "carlos"), t, "I can drive from Fair Oaks");
      await c.h.chatEdit(
        person(c, "carlos"),
        edited.id,
        "I can drive from Fair Oaks on Thursday",
        1,
      );
      const reply = await c.h.chatPost(luis, t, "Turf shoes are fine", { quotePostId: first.id });
      const mention = await c.h.chatPost(kendra, t, "@Luis Ortega I'll bring the cones", {
        mentionAdultIds: [await adultId(c, luis)],
      });
      const gone = await c.h.chatPost(c.s.bob, t, "wrong team, sorry");
      await c.h.chatRemove(luis, gone.id);
      await c.s.alice.call("PUT", `/v1/chat/posts/${reply.id}/reactions/thumbs_up`);
      c.env.OTHERS_POST = first.id;
      // 019 (US2 AS-2): the fit check at the largest text walks these too; the reply (quote, text, a chip) is the seed's tallest post.
      c.env.EDITED_POST = edited.id;
      c.env.REPLY_POST = reply.id;
      c.env.MENTION_POST = mention.id;
      c.env.LONG_TEXT = words(940); // 60 left: the counter shows from 900
    },
    checks: [],
  },
};
