/**
 * 015 T003: the world of family-events.test.ts, as a helper so the quickstart (step 3) can use it too. With `PRINT_FAMILY_EVENTS_SEED=1` the seed
 * prints gia's e-mail: `family-events seed guardian: <email>`. See the test file's header for who is who.
 */
import type { Actor, World } from "./_harness.js";
import { registerOk } from "./_registration-util.js";
import { enrol, GOLD, NAVY, putOn, WHITE } from "./_roster-util.js";
import {
  addOk,
  adminScope,
  cancelOk,
  changeOk,
  D34,
  gameBody,
  practiceBody,
  type ScheduleWorld,
  scheduleWorld,
  soonSlot,
} from "./_schedule-util.js";
import { shiftIso } from "./_util.js";

export interface Kid {
  childId: string;
  registrationId: string;
}
export interface FamilyEventsWorld {
  a: ScheduleWorld;
  b: ScheduleWorld;
  gia: Actor;
  ava: Kid;
  ben: Kid;
  sib: Actor;
  zed: Kid;
  abe: Kid;
  hank: Actor;
  hal: Kid;
  none: Actor;
  kay: Actor;
  /** event ids by label */
  ev: Record<string, string>;
}

/**
 * The seed of the file's world, exported for the quickstart: with `PRINT_FAMILY_EVENTS_SEED=1` it prints gia's e-mail (sign in as her on the phone;
 * the code comes from Mailpit).
 */
export async function seedFamilyEvents(world: World, tag: string): Promise<FamilyEventsWorld> {
  const a = await scheduleWorld(world, `${tag}-a`, { teams: [NAVY, GOLD, WHITE] });
  const b = await scheduleWorld(world, `${tag}-b`, { teams: [NAVY, GOLD] });
  const A = (team: string) => adminScope(a, a.team[team] as string);
  const B = (team: string) => adminScope(b, b.team[team] as string);
  const gia = await world.signIn(`${tag}-gia`, {
    profile: { firstName: "Gia", lastName: "Gray", phone: "+15125550181" },
  });
  const ava = await enrol(world, a, gia, { first: "Ava", last: "Gray", grade: "3", division: D34 });
  await putOn(a, ava.registrationId, NAVY);
  const avaB = await registerOk(gia, b.code, ava.childId, {
    grade: "3",
    divisionId: b.division[D34] as string,
  });
  await putOn(b, avaB, NAVY);
  const ben = await enrol(world, a, gia, { first: "Ben", last: "Gray", grade: "4", division: D34 });
  await putOn(a, ben.registrationId, GOLD);

  const sib = await world.signIn(`${tag}-sib`);
  const zed = await enrol(world, a, sib, { first: "Zed", last: "Zane", grade: "3", division: D34 });
  const abe = await enrol(world, a, sib, { first: "Abe", last: "Zane", grade: "4", division: D34 });
  await putOn(a, zed.registrationId, WHITE);
  await putOn(a, abe.registrationId, WHITE);

  const hank = await world.signIn(`${tag}-hank`);
  const hal = await enrol(world, b, hank, {
    first: "Hal",
    last: "Hart",
    grade: "3",
    division: D34,
  });
  await putOn(b, hal.registrationId, GOLD);

  const none = await world.signIn(`${tag}-none`);
  const kay = await world.signIn(`${tag}-kay`);
  await enrol(world, a, kay, { first: "Kit", last: "Kay", grade: "3", division: D34 });

  const t = a.today;
  const ev: Record<string, string> = {};
  const id = async (label: string, p: Promise<{ out: { eventIds: string[] } }>) => {
    ev[label] = (await p).out.eventIds[0] as string;
  };
  const soon = soonSlot();
  await id(
    "navy-soon",
    addOk(
      a.admin,
      A(NAVY),
      practiceBody(soon.date, { startTime: soon.startTime, endTime: soon.endTime }),
    ),
  );
  await id("navy-p2", addOk(a.admin, A(NAVY), practiceBody(shiftIso(t, 2))));
  await id("navy-game", addOk(a.admin, A(NAVY), gameBody(shiftIso(t, 3))));
  await id("navy-p9", addOk(a.admin, A(NAVY), practiceBody(shiftIso(t, 9))));
  await id("navy-p4", addOk(a.admin, A(NAVY), practiceBody(shiftIso(t, 4))));
  await id(
    "gold-game",
    addOk(a.admin, A(GOLD), gameBody(shiftIso(t, 3), { startTime: "10:00", endTime: "11:30" })),
  );
  await id("gold-p5", addOk(a.admin, A(GOLD), practiceBody(shiftIso(t, 5))));
  await id(
    "white-p2",
    addOk(
      a.admin,
      A(WHITE),
      practiceBody(shiftIso(t, 2), { startTime: "17:00", endTime: "18:00" }),
    ),
  );
  await id("white-p6", addOk(a.admin, A(WHITE), practiceBody(shiftIso(t, 6))));
  // org B: the same date and time as A.Navy's 2-day practice (a tie on starts_at: the id decides)
  await id("bnavy-p2", addOk(b.admin, B(NAVY), practiceBody(shiftIso(b.today, 2))));
  await id("bnavy-p7", addOk(b.admin, B(NAVY), practiceBody(shiftIso(b.today, 7))));
  await id(
    "bgold-p3",
    addOk(b.admin, B(GOLD), practiceBody(shiftIso(b.today, 3), { location: "Elsewhere" })),
  );
  // a cancelled one and a changed one
  await cancelOk(a.admin, A(NAVY), ev["navy-p4"] as string, 1, "lightning");
  await changeOk(a.admin, A(GOLD), ev["gold-p5"] as string, 1, {
    startTime: "19:00",
    endTime: "20:00",
  });

  if (process.env.PRINT_FAMILY_EVENTS_SEED === "1") {
    console.log(`family-events seed guardian: ${gia.email}`);
  }
  return {
    a,
    b,
    gia,
    ava: { childId: ava.childId, registrationId: ava.registrationId },
    ben,
    sib,
    zed,
    abe,
    hank,
    hal,
    none,
    kay,
    ev,
  };
}
