import type { PushMessage } from "@sm/contracts";

/** Result for one message, in the order sent. `transport_error` means the request itself failed (retry). */
export type Ticket =
  | { status: "ok"; id: string }
  | { status: "error"; code: string }
  | { status: "transport_error" };

export type Receipt = { status: "ok" } | { status: "error"; code: string };

/** contracts/push.md: `send(messages) -> tickets`, `receipts(ids) -> map`. Two implementations: Expo and fake. */
export interface PushSender {
  /** Same length and order as `messages`. Never throws for a network or HTTP failure. */
  send(messages: PushMessage[]): Promise<Ticket[]>;
  /** Only ids Expo has a receipt for are present. Throws if the request fails. */
  receipts(ids: string[]): Promise<Record<string, Receipt>>;
}
