/** 049: what one sign-up has signed so far, per child and paper. Held in memory only. */
import type { SignUpWaiver, WaiverSignatures } from "@sm/contracts";
import { WAIVER_WORDING_VERSION, type WaiverKind } from "@sm/domain";

export type PaperDraft = {
  typed: string;
  childTyped: string;
  tooYoung: boolean;
  /** What was answered, with what the parent was shown then; null until answered. */
  done: {
    answer: "signed" | "declined";
    fileId: string;
    childSigns: boolean;
    amountCents: number | null;
  } | null;
};
export type ChildPapers = Readonly<Partial<Record<WaiverKind, PaperDraft>>>;

export const EMPTY_PAPER: PaperDraft = { typed: "", childTyped: "", tooYoung: false, done: null };

export const answered = (
  w: SignUpWaiver,
  answer: "signed" | "declined",
): NonNullable<PaperDraft["done"]> => ({
  answer,
  fileId: w.fileId,
  childSigns: w.childSigns,
  amountCents: w.amountCents,
});

/** The answer still stands only while the club asks for exactly what the parent was shown. */
export function standing(w: SignUpWaiver, draft: PaperDraft | undefined) {
  const done = draft?.done;
  return done &&
    done.fileId === w.fileId &&
    done.childSigns === w.childSigns &&
    done.amountCents === w.amountCents
    ? done
    : null;
}

export const leftToSign = (waivers: readonly SignUpWaiver[], papers: ChildPapers): number =>
  waivers.filter((w) => !standing(w, papers[w.kind])).length;

/** Anything typed or answered is lost by leaving. */
export const hasPapers = (papers: ChildPapers): boolean =>
  Object.values(papers).some(
    (p) => p.done !== null || p.typed !== "" || p.childTyped !== "" || p.tooYoung,
  );

/** What goes with the sign-up: undefined when the season asks for nothing, null while a paper is unanswered. */
export function signaturesOf(
  waivers: readonly SignUpWaiver[],
  papers: ChildPapers,
): WaiverSignatures | null | undefined {
  if (waivers.length === 0) return undefined;
  const out: WaiverSignatures["papers"] = [];
  for (const w of waivers) {
    const draft = papers[w.kind];
    const done = standing(w, draft);
    if (!draft || !done) return null;
    const signed = done.answer === "signed";
    const child = signed && w.childSigns;
    out.push({
      kind: w.kind,
      fileId: w.fileId,
      childAsked: w.childSigns,
      amountCents: w.amountCents,
      answer: done.answer,
      typedName: signed ? draft.typed.trim() : null,
      childTypedName: child && !draft.tooYoung ? draft.childTyped.trim() : null,
      childTooYoung: child && draft.tooYoung,
    });
  }
  return { wordingVersion: WAIVER_WORDING_VERSION, papers: out };
}
