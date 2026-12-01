/** Push registration and consent. Accepts and answers 204 (the push lane asserts on `callsTo`). */
import { noContent, type RouteTable } from "./engine";

export function installPush(t: RouteTable): void {
  t.route("PUT", "/v1/push-registrations/:installationId", () => noContent());
  t.route("DELETE", "/v1/push-registrations/:installationId", () => noContent());
  t.route("DELETE", "/v1/push-registrations", () => noContent());
  t.route("POST", "/v1/consent", () => noContent());
}
