import { z } from "zod";
import { Uuid } from "./common.js";

export const RemoveGuardianParams = z.object({ childId: Uuid, guardianshipId: Uuid });
export const HandOffRequest = z.object({ toGuardianshipId: Uuid });
export type HandOffRequest = z.infer<typeof HandOffRequest>;
