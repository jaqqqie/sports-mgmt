/** Push registration and consent. Accepts and answers 204 (the push lane asserts on `callsTo`). */
import { RecordConsentRequest } from "@sm/contracts";
import { fail, noContent, type RouteTable } from "./engine";

export function installPush(t: RouteTable): void {
  t.route("PUT", "/v1/push-registrations/:installationId", () => noContent());
  t.route("DELETE", "/v1/push-registrations/:installationId", () => noContent());
  t.route("DELETE", "/v1/push-registrations", () => noContent());
  // 006: a body outside the contract (an unknown purpose or wording version) is a 422, as the API answers.
  t.route("POST", "/v1/consent", ({ body }) =>
    RecordConsentRequest.safeParse(body).success ? noContent() : fail(422, "validation_failed"),
  );
}
