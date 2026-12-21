import { z } from "zod";
import { IsoDate, Uuid } from "./common.js";

/**
 * 016 "Needs you" on Home (specs/016-needs-you contracts/api.md): what waits on the signed-in adult. 015's family events schemas stay
 * in `schedules.ts`.
 */
const NamedChild = z.strictObject({ id: Uuid, name: z.string() });

/** An open season sign-up of an org my children already play with. */
export const NeedsYouSignUp = z.strictObject({
  kind: z.literal("season_sign_up"),
  seasonId: Uuid,
  seasonName: z.string(),
  orgName: z.string(),
  closeDate: IsoDate.nullable(),
  /** The season's registration link code: the button opens the page the link opens. */
  code: z.string().min(1),
  /** The qualifying children, by display name. */
  children: z.array(NamedChild).min(1),
});
export type NeedsYouSignUp = z.infer<typeof NeedsYouSignUp>;

export const NeedsYouItem = NeedsYouSignUp;
export type NeedsYouItem = z.infer<typeof NeedsYouItem>;

/** `GET /v1/family/needs-you`: the sign-ups, in the server's order. */
export const NeedsYouResponse = z.object({ items: z.array(NeedsYouItem) });
export type NeedsYouResponse = z.infer<typeof NeedsYouResponse>;
