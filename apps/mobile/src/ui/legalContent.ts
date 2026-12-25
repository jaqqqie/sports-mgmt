/**
 * Placeholder legal copy for the Terms and Privacy sheets.
 * Replace the strings in this file when counsel supplies the final text.
 * Viewing a sheet never records agreement.
 */

import { TERMS_VERSION } from "@sm/contracts";

/**
 * 058: the version of this text and the create-account checkbox sentence. Change either and it needs a new
 * `TERMS_VERSION` (held together by `test/screens/terms-wording.test.tsx`).
 */
export const LEGAL_VERSION = TERMS_VERSION;

export type LegalDocId = "terms" | "privacy";

export type LegalSection = {
  heading: string;
  body: string;
};

export type LegalDoc = {
  title: string;
  updated: string;
  banner: string;
  sections: LegalSection[];
};

export const LEGAL_PLACEHOLDER_BANNER = "Placeholder — final text from counsel";

export const legalDocs: Record<LegalDocId, LegalDoc> = {
  terms: {
    title: "Terms of Service",
    updated: "Last updated Dec 2026",
    banner: LEGAL_PLACEHOLDER_BANNER,
    sections: [
      {
        heading: "1. The Sideline360 service",
        body: "Placeholder sentence describing the family account, club registration, and sideline tools.",
      },
      {
        heading: "2. Parent and guardian accounts",
        body: "Placeholder sentence describing who may create an account and confirm they are a parent or legal guardian.",
      },
      {
        heading: "3. Youth player information",
        body: "Placeholder sentence describing added protections for information about minors.",
      },
      {
        heading: "4. Payments",
        body: "Placeholder sentence describing how season fees are paid to the organization.",
      },
      {
        heading: "5. Acceptable use",
        body: "Placeholder sentence describing how families and clubs may use the service.",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    updated: "Last updated Dec 2026",
    banner: LEGAL_PLACEHOLDER_BANNER,
    sections: [
      {
        heading: "1. Information We Collect",
        body: "Placeholder sentence describing the account, player, and payment details collected.",
      },
      {
        heading: "2. How We Use Information",
        body: "Placeholder sentence describing why the information is used.",
      },
      {
        heading: "3. Youth Player Information",
        body: "Placeholder sentence describing added protections for information about minors.",
      },
      {
        heading: "4. Sharing",
        body: "Placeholder sentence describing when information is shared with a club or league.",
      },
      {
        heading: "5. Your Choices",
        body: "Placeholder sentence describing how families can review or delete their information.",
      },
    ],
  },
};

export const LEGAL_VIEW_ONLY =
  "Viewing only. Closing this page doesn't accept anything. Your agreement is the checkbox on Create Account.";
