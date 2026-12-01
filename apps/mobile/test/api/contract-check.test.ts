/**
 * contracts/api.md: in dev and test builds the client checks every 2xx body against its `@sm/contracts`
 * schema, so a fixture (or a real response) that drifts fails loudly, naming the route.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { api, ContractError } from "@/api/client";
import { c1AsAlice, ID } from "../fixtures";

jest.mock("@/auth/session", () => ({
  getAccessToken: async () => "token",
  refreshAccessToken: async () => null,
  sessionExpired: async () => {},
}));

const answer = (body: unknown) =>
  jest.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response);

afterEach(() => {
  jest.restoreAllMocks();
});

describe("[contracts/api.md] response validation in dev and test", () => {
  it("accepts a body that matches", async () => {
    answer(c1AsAlice());
    await expect(api.getChild(ID.c1)).resolves.toMatchObject({ id: ID.c1 });
  });

  it("throws a ContractError naming the route (ids and values left out) when the body drifts", async () => {
    answer({ ...c1AsAlice(), firstName: 42 });
    const error = await api.getChild(ID.c1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    const message = (error as Error).message;
    expect(message).toContain("GET /v1/children/:id");
    expect(message).toContain("firstName");
    expect(message).not.toContain(ID.c1);
    expect(message).not.toContain("42");
  });
});
