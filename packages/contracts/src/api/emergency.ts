import { z } from "zod";
import { IsoDate, IsoDateTime, PhoneE164, Uuid } from "./common.js";
import { ContactValue, HealthValue } from "./details.js";
import { SchoolGrade } from "./registrations.js";

/**
 * The coach's emergency page (048, ADR 0030). Sensitive: kept on the phone only in the encrypted copy, never logged. Strict:
 * a field added by mistake fails the API's own test parse.
 */
export const EmergencyPlayer = z.strictObject({
  registrationId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  grade: SchoolGrade,
  age: z.number().int().min(0),
  /** False: this family has shared no emergency details, which is not "no allergies". */
  shared: z.boolean(),
  /** Null while `shared`: not given. */
  health: HealthValue.nullable(),
  contacts: z.array(ContactValue),
  guardians: z.array(z.strictObject({ name: z.string(), phone: PhoneE164 })),
});
export type EmergencyPlayer = z.infer<typeof EmergencyPlayer>;

export const EmergencyTeam = z.strictObject({
  teamId: Uuid,
  teamName: z.string(),
  orgName: z.string(),
  /** The season's end date: the phone drops the team after it. */
  lastDay: IsoDate,
  players: z.array(EmergencyPlayer),
});
export type EmergencyTeam = z.infer<typeof EmergencyTeam>;

export const EmergencyDetails = z.strictObject({ teams: z.array(EmergencyTeam) });
export type EmergencyDetails = z.infer<typeof EmergencyDetails>;

export const EmergencyOpening = z.object({
  /** Made on the phone, so sending it again changes nothing. */
  id: Uuid,
  registrationId: Uuid,
  openedAt: IsoDateTime,
});
export type EmergencyOpening = z.infer<typeof EmergencyOpening>;
export const RecordOpeningsRequest = z.object({ openings: z.array(EmergencyOpening).max(200) });
export type RecordOpeningsRequest = z.infer<typeof RecordOpeningsRequest>;
/** Every id dealt with, refused ones too: the phone forgets these. */
export const RecordOpeningsResponse = z.object({ done: z.array(Uuid) });
export type RecordOpeningsResponse = z.infer<typeof RecordOpeningsResponse>;
