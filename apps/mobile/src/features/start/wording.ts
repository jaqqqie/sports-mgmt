/** 051: every string starting a league or club says, and our check of it. */
export const INTENT = {
  title: "What brings you here?",
  parent: "I'm a parent or guardian",
  run: "I run a league or club",
} as const;

export const START = {
  title: "Start a league or club",
  choose: "What are you starting?",
  club: "Just my club",
  league: "A league with several clubs",
  clubName: "Club name",
  leagueName: "League name",
  nameMissing: "Enter a name.",
  check:
    "You can set things up right away. Sign-ups, public listing and card payments open after our check.",
  create: "Create",
  notNow: "Not now",
  firstSeason: "Set up your first season",
} as const;

export const CLUBS = {
  addYours: "Add your clubs",
  addOne: "Add a club",
  name: "Club name",
  who: "Who runs it?",
  me: "I do",
  other: "Someone else",
  whoMissing: "Choose who runs it.",
  save: "Add club",
  done: "Done",
  added: (name: string): string => `${name} added.`,
  noAdmin: "No admin yet",
  invited: (name: string | null): string => (name ? `Invited ${name}` : "Invite pending"),
  invite: "Invite an admin",
  inviteAgain: "Invite again",
  inviteTitle: "Invite who runs it",
  inviteFor: (club: string): string => `Who runs ${club}?`,
  theirName: "Their name",
  theirNameMissing: "Enter their name.",
  send: "Create invite and share",
  ready: "Invite ready to share",
  copy: "Copy link",
  copied: "Link copied.",
  cantInvite: "This club can't be invited from here. It may already have an admin.",
} as const;

/** Under a form whose last try got no answer (see `unanswered`). */
export const UNANSWERED = "We didn't get an answer. Try again to finish.";

export const APPROVAL = {
  waiting: "Waiting for our check",
  withLeague: "Waiting with its league",
  declined: "Declined",
  opens: "Sign-ups, public listing and card payments open once it's approved.",
  reason: (reason: string): string => `Reason: ${reason}`,
  correct: "Correct the name",
  name: "Name",
  save: "Save name",
  sendAgain: "Send again",
} as const;

/** Under a button that waits for our check, and for a 409 `not_approved`. */
export const NOT_APPROVED = {
  signUps: "Sign-ups open after our check.",
  listing: "Public listing opens after our check.",
  payments: "Card payments open after our check.",
} as const;

export const START_ERRORS = {
  waiting_limit: "You already have 3 waiting for our check. Try again once one is approved.",
  club_limit: "A league can have up to 50 clubs.",
  already_approved:
    "This is already approved, so the name can't be changed here. Ask us to change it.",
  validation_failed: "Check the name and try again.",
} as const;
