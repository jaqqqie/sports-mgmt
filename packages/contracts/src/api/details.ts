import { CHILD_ITEMS, PRIVATE_ITEMS, SIGNUP_ITEMS, SIZES, VOLUNTEER_ROLES } from "@sm/domain";
import { z } from "zod";
import { IsoDate, IsoDateTime, PhoneE164, Uuid } from "./common.js";

/**
 * A child's details and a season's answers (047, ADR 0029). Sensitive: never logged, never in an audit row, a notice or an
 * error. Responses reuse the request shapes, so a value the database holds always parses.
 */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // Postgres can't store these, and its error for them would quote the text.
    .refine((s) => !s.includes("\0") && !/\p{Surrogate}/u.test(s));

export const ChildItem = z.enum(CHILD_ITEMS);
export const SignupItemKey = z.enum(SIGNUP_ITEMS);

export const AddressValue = z.object({
  line1: text(100),
  line2: text(100).nullable(),
  city: text(60),
  state: z.string().regex(/^[A-Z]{2}$/),
  zip: z.string().regex(/^\d{5}(-\d{4})?$/),
});
export type AddressValue = z.infer<typeof AddressValue>;
export const ContactValue = z.object({
  name: text(100),
  relationship: text(40),
  phone: PhoneE164,
});
export type ContactValue = z.infer<typeof ContactValue>;
/** "Nothing to tell", or a note: never both, never neither. */
export const HealthValue = z
  .object({ nothing: z.boolean(), note: text(1000).nullable() })
  .refine((h) => h.nothing === (h.note === null));
export type HealthValue = z.infer<typeof HealthValue>;
export const DoctorValue = z.object({ name: text(100), phone: PhoneE164 });
export type DoctorValue = z.infer<typeof DoctorValue>;
export const InsuranceValue = z.object({ company: text(100), policyNumber: text(50) });
export type InsuranceValue = z.infer<typeof InsuranceValue>;
export const SchoolValue = z.object({ school: text(100), district: text(100).nullable() });
export type SchoolValue = z.infer<typeof SchoolValue>;

const stored = <T extends z.ZodType>(value: T) =>
  z.object({ value, version: z.number().int().min(1), confirmedAt: IsoDateTime }).nullable();
const change = <T extends z.ZodType>(value: T) =>
  /** version null: none is stored. value null: clear it. */
  z.object({ version: z.number().int().min(1).nullable(), value: value.nullable() }).optional();

const Size = z.enum(SIZES).nullable();
/** null = skipped. The API refuses a value for something the season doesn't ask. */
export const SeasonAnswers = z.object({
  jersey: Size,
  pants: Size,
  tshirt: Size,
  shorts: Size,
  headIn: z.number().min(15).max(30).multipleOf(0.1).nullable(),
  heightIn: z.number().int().min(24).max(90).nullable(),
  weightLb: z.number().int().min(20).max(400).nullable(),
  tackleSeasons: z.number().int().min(0).max(15).nullable(),
  jerseyNumbers: z.array(z.number().int().min(0).max(99)).min(1).max(3).nullable(),
  volunteer: z.array(z.enum(VOLUNTEER_ROLES)).nullable(),
  siblingsTogether: z.boolean().nullable(),
});
export type SeasonAnswers = z.infer<typeof SeasonAnswers>;

// --- Guardian side ---
export const ChildDetails = z.object({
  items: z.object({
    address: stored(AddressValue),
    contact_1: stored(ContactValue),
    contact_2: stored(ContactValue),
    health: stored(HealthValue),
    doctor: stored(DoctorValue),
    insurance: stored(InsuranceValue),
    school: stored(SchoolValue),
  }),
  /** Set when an address is hidden from the caller. The same whether or not one is stored. */
  hidden: z.object({ orgNames: z.array(z.string()), school: z.boolean() }).nullable(),
  /** The other guardians it is hidden from; [] for a guardian it is hidden from. */
  hiddenFrom: z.array(
    z.object({ guardianName: z.string(), orgName: z.string(), school: z.boolean() }),
  ),
  /** The other guardians who can see the address; [] for a guardian it is hidden from. */
  seenBy: z.array(z.string()),
  /** The child's newest sign-up of any club, to fill the next one in. */
  last: z
    .object({
      grade: z.string(),
      ageAsOf: IsoDate,
      answers: SeasonAnswers.nullable(),
    })
    .nullable(),
});
export type ChildDetails = z.infer<typeof ChildDetails>;

export const SaveChildDetailsRequest = z.object({
  items: z.strictObject({
    address: change(AddressValue),
    contact_1: change(ContactValue),
    contact_2: change(ContactValue),
    health: change(HealthValue),
    doctor: change(DoctorValue),
    insurance: change(InsuranceValue),
    school: change(SchoolValue),
  }),
});
export type SaveChildDetailsRequest = z.infer<typeof SaveChildDetailsRequest>;

/** Sent with a sign-up under sharing wording 3. `seen`: the version of each child item asked that the parent was shown. */
export const RegisterDetails = z.object({
  questionsVersion: z.number().int().min(0),
  seen: z.partialRecord(ChildItem, z.number().int().min(1).nullable()),
  addressWithheld: z.boolean(),
  answers: SeasonAnswers.partial(),
});
export type RegisterDetails = z.infer<typeof RegisterDetails>;

// --- Admin side ---
export const RegistrationDetails = z.object({
  /** The items this family agreed to share at this sign-up. */
  shared: z.array(SignupItemKey),
  answers: SeasonAnswers,
  contacts: z.object({ contact_1: ContactValue.nullable(), contact_2: ContactValue.nullable() }),
  school: SchoolValue.nullable(),
  /** The private items that have a value; the value itself takes `private-details`. */
  given: z.array(z.enum(PRIVATE_ITEMS)),
  /** Hidden from this admin, who is a guardian under a court order. */
  hidden: z.array(ChildItem),
  /** The clubs to ask about that. */
  hiddenBy: z.array(z.string()),
  /** Left out because of a court order, or hidden from the guardian who signed up: speak to the family. */
  addressWithheld: z.boolean(),
  hiddenFrom: z.array(
    z.object({
      guardianId: Uuid,
      guardianName: z.string(),
      orgName: z.string(),
      school: z.boolean(),
      /** Set by this club: only it can lift it, and only it sees the next three. */
      mine: z.boolean(),
      orderDate: IsoDate.nullable(),
      setAt: IsoDateTime.nullable(),
      setByName: z.string().nullable(),
    }),
  ),
});
export type RegistrationDetails = z.infer<typeof RegistrationDetails>;

export const PrivateDetails = z.object({
  address: AddressValue.nullable(),
  health: HealthValue.nullable(),
  doctor: DoctorValue.nullable(),
  insurance: InsuranceValue.nullable(),
  hidden: z.array(ChildItem),
});
export type PrivateDetails = z.infer<typeof PrivateDetails>;

export const HideAddressRequest = z.object({
  orderDate: IsoDate,
  /** "The club holds a copy of the order." */
  holdsOrder: z.boolean(),
  school: z.boolean(),
});
export type HideAddressRequest = z.infer<typeof HideAddressRequest>;
export const RegistrationGuardianParams = z.object({
  orgId: Uuid,
  seasonId: Uuid,
  registrationId: Uuid,
  guardianId: Uuid,
});
