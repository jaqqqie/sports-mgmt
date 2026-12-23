/** 049 A5, A6: the signed records, as a family and as the club read them. */
import { describe, expect, it } from "@jest/globals";
import SeasonRoute from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]";
import ClubRoute from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers/[registrationId]";
import SignedRoute from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers/signed";
import ChildRoute from "@/app/(tabs)/kids/[childId]";
import FamilyRoute from "@/app/(tabs)/kids/[childId]/waivers";
import { press, textOf } from "../_support";
import { feesGuardianApi } from "../fake-api/fees-guardian";
import { REG, registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";
import { intercept, json, paper, pdf } from "../waivers-support";

const AT = "2027-06-01T15:00:00.000Z";
const signed = (over: Record<string, unknown> = {}) => ({
  kind: "concussion",
  answer: "signed",
  fileName: "concussion.pdf",
  typedName: "Priya Ortega",
  childTypedName: "Leo",
  childTooYoung: false,
  amountCents: null,
  childName: "Leo Ortega",
  signerName: "Priya Ortega",
  openedAt: AT,
  signedAt: AT,
  wordingVersion: "waiver.sign.v1",
  sha256: "ab",
  ...over,
});
const declined = () =>
  signed({ kind: "photo", answer: "declined", typedName: null, childTypedName: null });
const params = { orgId: ORG1, seasonId: SID.fall27 };

describe("[049 A5] a family's signed papers", () => {
  const open = async (papers: unknown[]) => {
    const api = registrationApi(regSeasonWorld());
    const posts: string[] = [];
    intercept(api, (r) => {
      if (!r.path.includes("/waivers")) return undefined;
      if (r.method === "GET") return json(200, { papers });
      posts.push(r.path);
      return pdf();
    });
    const r = await renderApp(<FamilyRoute />, {
      api,
      params: { childId: REG.leo, registrationId: REG.regLeo },
    });
    return { r, posts };
  };

  it("opens a signed PDF; a no to photos has none", async () => {
    const { r, posts } = await open([signed(), declined()]);
    expect(r.queryByTestId("signed-photo-open")).toBeNull();
    expect(r.queryByTestId("signed-concussion-opened")).not.toBeNull();
    await press(r, "signed-concussion-open");
    expect(posts).toEqual([
      `/v1/children/${REG.leo}/registrations/${REG.regLeo}/waivers/concussion/open`,
    ]);
    expect(r.queryByTestId("pdf-web")).not.toBeNull();
  });

  it("says so when the sign-up has none", async () => {
    const { r } = await open([]);
    expect(r.queryByTestId("signed-none")).not.toBeNull();
  });

  it("is reached from the child's page after the sign-up ended", async () => {
    const api = feesGuardianApi(
      { me: aliceMe, children: [c1AsAlice()], activity: { [ID.c1]: [] } },
      { items: { [ID.c1]: [] } },
    );
    intercept(api, (r) =>
      r.method === "GET" && r.path === `/v1/children/${ID.c1}/registrations`
        ? json(200, {
            items: [],
            endedSigned: [{ registrationId: REG.regLeo, seasonName: "Fall 2026", orgName: "Club" }],
          })
        : undefined,
    );
    const r = await renderApp(<ChildRoute />, { api, params: { childId: ID.c1 } });
    await press(r, "child-ended-waivers");
    expect(JSON.stringify(r.router.lastHref())).toContain(REG.regLeo);
  });
});

function clubWorld(permissions: string[]) {
  const world = regSeasonWorld();
  world.admin?.orgs.find((o) => o.id === ORG1)?.permissions.push(...(permissions as never[]));
  return registrationApi(world);
}

describe("[049 A6] the club's view", () => {
  it.each([
    [["registrations.manage"], true, false],
    [["registration_details.read"], false, true],
    [[], false, false],
  ])("the season page rows with %j", async (permissions, waivers, who) => {
    const r = await renderApp(<SeasonRoute />, { api: clubWorld(permissions), params });
    expect(r.queryByTestId("season-waivers") !== null).toBe(waivers);
    expect(r.queryByTestId("season-who-signed") !== null).toBe(who);
  });

  it("tells apart signed, not signed, no to photos, too young and an older PDF", async () => {
    const api = registrationApi(regSeasonWorld());
    const entry = (kind: string, over: Record<string, unknown> = {}) => ({
      kind,
      answer: "signed",
      childSigned: null,
      current: true,
      signedAt: AT,
      ...over,
    });
    intercept(api, (r) => {
      if (r.path.endsWith("/waivers/signatures"))
        return json(200, {
          signUps: [
            {
              registrationId: REG.regLeo,
              childName: "Leo Ortega",
              status: "active",
              papers: [
                entry("concussion", { childSigned: "too_young" }),
                entry("liability", { current: false }),
                entry("photo", { answer: "declined" }),
              ],
            },
            {
              registrationId: REG.regSofia,
              childName: "Sofia Ortega",
              status: "active",
              papers: [],
            },
          ],
        });
      // Without `registrations.manage` the season's own list is refused.
      if (r.path.endsWith("/waivers"))
        return json(404, { error: { code: "not_found", message: "fake" } });
      return undefined;
    });
    const r = await renderApp(<SignedRoute />, { api, params });
    const leo = textOf(r.byTestId(`who-${REG.regLeo}`));
    for (const word of [/too young/i, /older/i, /no to photos/i]) expect(leo).toMatch(word);
    expect(textOf(r.byTestId(`who-${REG.regSofia}`))).toMatch(/not signed/i);
    await press(r, `who-${REG.regLeo}`);
    expect(r.router.lastHref()).toContain(REG.regLeo);
  });

  it("never says older of a no, nor of a paper the season no longer asks", async () => {
    const api = registrationApi(regSeasonWorld());
    const old = { childSigned: null, current: false, signedAt: AT };
    intercept(api, (r) => {
      if (r.path.endsWith("/waivers/signatures"))
        return json(200, {
          signUps: [
            {
              registrationId: REG.regLeo,
              childName: "Leo Ortega",
              status: "active",
              papers: [
                { ...old, kind: "concussion", answer: "signed" },
                { ...old, kind: "photo", answer: "declined" },
              ],
            },
          ],
        });
      if (r.path.endsWith("/waivers"))
        return json(200, {
          seasonName: "Fall 2027",
          waivers: [{ ...paper("photo", 2), version: 2, updatedAt: AT }],
        });
      return undefined;
    });
    const r = await renderApp(<SignedRoute />, { api, params });
    const leo = textOf(r.byTestId(`who-${REG.regLeo}`));
    expect(leo).not.toMatch(/older/i);
    expect(leo).toMatch(/no longer asked/i);
  });

  it("shows the signer's email and opens the club's copy", async () => {
    const api = registrationApi(regSeasonWorld());
    const posts: string[] = [];
    intercept(api, (r) => {
      if (!r.path.includes("/waivers")) return undefined;
      if (r.method === "GET")
        return json(200, { papers: [signed({ signerEmail: "priya@example.test" })] });
      posts.push(r.path);
      return pdf();
    });
    const r = await renderApp(<ClubRoute />, {
      api,
      params: { ...params, registrationId: REG.regLeo },
    });
    expect(r.queryByTestId("signed-concussion-email")).not.toBeNull();
    await press(r, "signed-concussion-open");
    expect(posts[0]).toContain(`/admin/orgs/${ORG1}/`);
  });
});
