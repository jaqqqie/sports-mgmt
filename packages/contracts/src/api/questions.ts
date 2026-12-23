import { SPORTS, SWITCHED_ITEMS } from "@sm/domain";
import { z } from "zod";

/** What a season's sign-up asks (047). `items` leaves out the three that are always asked. */
const Items = z.array(z.enum(SWITCHED_ITEMS));

export const SeasonQuestions = z.object({
  seasonName: z.string(),
  sport: z.enum(SPORTS),
  /** 0: never saved, so the sport's own list. */
  version: z.number().int().min(0),
  items: Items,
});
export type SeasonQuestions = z.infer<typeof SeasonQuestions>;

export const SetSeasonQuestionsRequest = z.object({
  expectedVersion: z.number().int().min(0),
  items: Items,
});
export type SetSeasonQuestionsRequest = z.infer<typeof SetSeasonQuestionsRequest>;
