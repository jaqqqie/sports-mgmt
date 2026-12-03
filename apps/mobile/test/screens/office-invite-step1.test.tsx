/**
 * T062-G2 [US1-1, US1-2] Invite staff, step 1 with the four real roles of the example org (Admin, Registrar, Treasurer, Coach, the roles'
 * order): each option carries its description, and Next on Registrar opens step 2 titled "Invite a registrar".
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Invite from "@/app/(tabs)/admin/[orgId]/invite";
import InviteStep1 from "@/app/(tabs)/admin/[orgId]/staff/invite/index";
import type { RenderedApp } from "../_helpers";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import {
  ADMIN,
  COACH,
  ORG1,
  officeWorld,
  REGISTRAR,
  REGISTRAR_DESCRIPTION,
  TREASURER,
  TREASURER_DESCRIPTION,
} from "../office-support";
import { renderApp } from "../render";
import { SID } from "../seasons-support";
import { queryParams } from "../stack-sim";

const open = (extra: Record<string, unknown> = {}) =>
  renderApp(<InviteStep1 />, {
    api: newApi(officeWorld()),
    params: { orgId: ORG1, seasonId: SID.fall27 },
    ...extra,
  });
const options = (r: RenderedApp) => r.view.queryAllByTestId("staff-invite-role-option");
const choose = async (r: RenderedApp, label: string) => {
  const hit = options(r).find((n) => textOf(n).trim() === label);
  if (!hit) throw new Error(`No role option ${label}`);
  await userEvent.press(hit);
  await r.settle();
};

describe("[US1-1] step 1 with the four roles", () => {
  it("lists Admin, Registrar, Treasurer and Coach in that order, each with its description", async () => {
    const r = await open();
    expect(options(r).map((n) => textOf(n).trim())).toEqual([
      "Admin",
      "Registrar",
      "Treasurer",
      "Coach",
    ]);
    const hints = Object.fromEntries(
      options(r).map((n) => [textOf(n).trim(), n.props.accessibilityHint]),
    );
    expect(hints).toEqual({
      Admin: ADMIN.description,
      Registrar: REGISTRAR_DESCRIPTION,
      Treasurer: TREASURER_DESCRIPTION,
      Coach: COACH.description,
    });
    expect(REGISTRAR.invitable && TREASURER.invitable).toBe(true);
  });

  it("Next on Registrar opens step 2 titled 'Invite a registrar' (no season or team step)", async () => {
    const r = await open();
    await choose(r, "Registrar");
    await press(r, "staff-invite-next");
    const href = r.router.lastHref() ?? "";
    expect(href).toMatch(new RegExp(`^/\\(tabs\\)/admin/${ORG1}/invite\\?.*roleKey=registrar`));
    expect(href).toContain("origin=staff");
    const step2 = await renderApp(<Invite />, {
      api: newApi(officeWorld()),
      params: { orgId: ORG1, ...queryParams(href) },
    });
    expect(harness.title).toBe("Invite a registrar");
    expect(step2.queryByTestId("admin-invite-name")).not.toBeNull();
  });

  it("Treasurer reads 'Invite a treasurer'", async () => {
    const r = await open();
    await choose(r, "Treasurer");
    await press(r, "staff-invite-next");
    await renderApp(<Invite />, {
      api: newApi(officeWorld()),
      params: { orgId: ORG1, ...queryParams(r.router.lastHref() ?? "") },
    });
    expect(harness.title).toBe("Invite a treasurer");
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "invite step 1 with four roles", (v) => open(v));
