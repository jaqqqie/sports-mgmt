/** Every string the waiver screens say (049). The words above a Sign button are `waiverSignWording` of `@sm/domain`, a record. */
import {
  formatMoney,
  possessive,
  timeLabel,
  type WaiverKind,
  waiverEquipmentWording,
} from "@sm/domain";
import { dayOf } from "@/features/registration/wording";

export const PAPER: Readonly<Record<WaiverKind, string>> = {
  concussion: "Concussion",
  liability: "Liability waiver",
  conduct: "Code of conduct",
  photo: "Photo release",
  equipment: "Equipment return",
  volunteer: "Volunteer duties",
};

/** A moment in the phone's time zone: "Jun 1, 2027, 10:00 AM". */
export const momentOf = (iso: string): string => {
  const d = new Date(iso);
  return `${dayOf(iso)}, ${timeLabel(`${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`)}`;
};

export const SIGN = {
  title: "Read and sign",
  intro: (n: number): string =>
    n === 1 ? "1 paper. Signed once each season." : `${n} papers. Signed once each season.`,
  open: "Open and read",
  openAgain: "Open it again",
  read: "You have read it",
  readFirst: "Open it before you sign.",
  typedName: "Type your full name to sign",
  fullNameHint: "First and last name",
  childName: (child: string): string => `${child} types their name`,
  tooYoung: (child: string): string => `${child} is too young to sign`,
  sign: "Sign",
  canSayNo: "You can say no",
  sayNo: "Say no",
  saidNo: "You said no",
  changeAnswer: "Change my answer",
  signedAs: (name: string): string => `Signed as ${name}`,
  childSignedAs: (child: string, name: string): string => `${child} signed as ${name}`,
  childTooYoung: (child: string): string => `${child} is too young to sign`,
  changeSignature: "Sign again",
  paperChanged: "The club changed this paper. Look at it again and sign.",
  continue: (left: number): string => (left === 0 ? "Continue" : `Continue · ${left} left to sign`),
  papersChanged: "The club changed the papers. Check what still needs your signature.",
  notOpened: "Open this paper again, then sign it.",
  fix: "Check your names and answers, then sign again.",
  papersGone: "The club no longer asks you to sign any papers for this season.",
} as const;

export const VIEWER = {
  close: "Close",
  share: "Share or save",
  openOutside: "Open the PDF again",
  opened: "The PDF was opened in your PDF app.",
  loading: "Opening the PDF",
  noApp: "No app on this phone can open a PDF. Install one, then try again.",
  cannotShow: "This PDF could not be shown. Tell the club if it happens again.",
  damaged:
    "Warning: this file no longer matches what was signed, so it is not shown. Tell the club.",
  retry: "Try again",
} as const;

export const SIGNED = {
  title: "Signed waivers",
  row: "Signed waivers",
  none: "No signed waivers for this sign-up.",
  open: "Open the PDF",
  signed: "Signed",
  youSaidNo: "You said no",
  saidNo: "Said no to photos",
  name: (name: string): string => `Name typed: ${name}`,
  childName: (child: string, name: string): string => `${possessive(child)} typed name: ${name}`,
  childTooYoung: (child: string): string => `${child} was too young to sign`,
  /** The promise in the words it was signed under. */
  agreed: (cents: number, version: string): string =>
    `Agreed to: “${waiverEquipmentWording(cents, version) ?? formatMoney(cents)}”`,
  openedAt: (at: string): string => `PDF opened ${momentOf(at)}`,
  by: (name: string, at: string): string => `By ${name} on ${momentOf(at)}`,
} as const;

export const ADMIN = {
  row: "Waivers",
  rowDetail: "PDFs that parents sign at sign-up",
  title: "Waivers",
  section: "To sign",
  lead: "Parents must open each PDF before they can sign it.",
  advice: "Ask a lawyer or your insurer about the texts you use.",
  changes:
    "Replacing a PDF does not change signatures already given. Families who already signed up are not asked again.",
  add: "Add PDF",
  look: "Look at it",
  replace: "Replace",
  remove: "Remove",
  childSigns: "Child signs too",
  photoNo: "Families can answer no",
  amount: "Amount if equipment is not returned",
  amountHint: "$1 to $2,000",
  amountInvalid: "Enter an amount from $1 to $2,000.",
  saveAmount: "Save amount",
  none: "No PDF yet.",
  size: (bytes: number): string =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`,
  tooBig: "This file is too big. A PDF can be up to 5 MB.",
  notPdf: "This file is not a PDF.",
  noRoom: "Your club has no room for more PDFs. Contact us for more.",
  archived: "This season is archived, so its waivers can't change.",
  noLiability: "This season has no liability waiver. You can still open registration.",
  removeConfirm: {
    title: (paper: string): string => `Remove ${paper}?`,
    message: "New sign-ups won't be asked to sign it. Signatures already given are kept.",
    confirm: "Remove",
  },
} as const;

export const WHO = {
  row: "Who signed",
  rowDetail: "Signatures for this season",
  title: "Who signed",
  none: "No sign-ups yet.",
  ended: { withdrawn: "Withdrawn", removed: "Removed" } as const,
  signed: "Signed",
  notSigned: "Not signed",
  saidNo: "Said no to photos",
  tooYoung: "Signed, child too young",
  older: "Signed an older PDF",
  notAsked: "No longer asked",
} as const;
