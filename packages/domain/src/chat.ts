import { possessive } from "./activity.js";
import { timeLabel } from "./schedule.js";

// 012 chat wording (contracts/api.md "Wording"). Pure: no Intl, no Date time-zone math (011's rule). Role words come only from the
// data passed in (`tag`), never from literals here.

// Structural copies of the contracts' ChatPlace / ChatEmoji (domain does not depend on contracts); the tests pin the six names.
type ChatPlace = "team_staff" | "org_moderator" | "family";
type ChatEmoji = "thumbs_up" | "heart" | "laugh" | "wow" | "sad" | "pray";
type ChatNoticeKind =
  | "admin_chat_post_reported"
  | "chat_report_closed"
  | "staff_chat_report_closed"
  | "admin_chat_report_closed";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parts(date: string): { y: number; m: number; d: number } {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return { y, m, d };
}

/** Days since 1970-01-01 of a civil date (proleptic Gregorian). */
function dayNumber(date: string): number {
  const { y: yy, m, d } = parts(date);
  const y = m <= 2 ? yy - 1 : yy;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function weekdayIndex(date: string): number {
  return (((dayNumber(date) + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
}

function shortDate(date: string, today: string): string {
  const { y, m, d } = parts(date);
  const base = `${MONTHS[m - 1]} ${d}`;
  return y === parts(today).y ? base : `${base}, ${y}`;
}

/** Chat list time: "4:12 PM", "Yesterday", "Sat", "Aug 28", "Aug 28, 2026". */
export function chatListTime(localDate: string, localTime: string, today: string): string {
  const ago = dayNumber(today) - dayNumber(localDate);
  if (ago === 0) return timeLabel(localTime);
  if (ago === 1) return "Yesterday";
  if (ago >= 2 && ago <= 6) return (WEEKDAYS[weekdayIndex(localDate)] ?? "").slice(0, 3);
  return shortDate(localDate, today);
}

/** Day separator: "Today", "Yesterday", "Saturday, Sep 4" (with the year when it differs). */
export function daySeparator(localDate: string, today: string): string {
  const ago = dayNumber(today) - dayNumber(localDate);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return `${WEEKDAYS[weekdayIndex(localDate)]}, ${shortDate(localDate, today)}`;
}

export const CHAT_GROUP_WINDOW_MS = 5 * 60 * 1000;

/** US1-4: same sender, under 5 minutes after the previous post, same local day. */
export function groupPosts<
  T extends { sender: { adultId: string }; at: string; localDate: string },
>(posts: readonly T[]): { post: T; startsGroup: boolean }[] {
  return posts.map((post, i) => {
    const prev = posts[i - 1];
    const startsGroup =
      prev === undefined ||
      prev.sender.adultId !== post.sender.adultId ||
      prev.localDate !== post.localDate ||
      Date.parse(post.at) - Date.parse(prev.at) >= CHAT_GROUP_WINDOW_MS;
    return { post, startsGroup };
  });
}

/** Family shows "Parent"; the others show their role-data tag. */
export function chatTagLabel(s: { place: ChatPlace; tag: string | null }): string {
  return s.place === "family" ? "Parent" : (s.tag ?? "");
}

/** First and last name initials, upper case. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return "";
  const pick = (w: string) => [...w][0]?.toLocaleUpperCase() ?? "";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  return pick(first) + (last === undefined ? "" : pick(last));
}

export function typingLine(names: readonly string[]): string {
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return `${names.length} people are typing…`;
}

export type TextSegment =
  | { kind: "text"; text: string }
  | { kind: "mention"; text: string; adultId: string }
  | { kind: "link"; text: string; href: string };

type MentionInput = { adultId: string; snapshot: string; inRoom: boolean };

/** Splits text into plain, mention ("@" + snapshot, only for people still in the room) and http(s) link segments. */
export function textSegments(text: string, mentions: readonly MentionInput[]): TextSegment[] {
  const found: { start: number; end: number; seg: TextSegment }[] = [];
  for (const m of mentions) {
    if (!m.inRoom) continue;
    const needle = `@${m.snapshot}`;
    let from = 0;
    for (;;) {
      const at = text.indexOf(needle, from);
      if (at < 0) break;
      found.push({
        start: at,
        end: at + needle.length,
        seg: { kind: "mention", text: needle, adultId: m.adultId },
      });
      from = at + needle.length;
    }
  }
  for (const l of text.matchAll(/https?:\/\/[^\s<>]+/g)) {
    const url = l[0].replace(/[.,;:!?)\]]+$/, "");
    found.push({
      start: l.index,
      end: l.index + url.length,
      seg: { kind: "link", text: url, href: url },
    });
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: TextSegment[] = [];
  let pos = 0;
  for (const f of found) {
    if (f.start < pos) continue;
    if (f.start > pos) out.push({ kind: "text", text: text.slice(pos, f.start) });
    out.push(f.seg);
    pos = f.end;
  }
  if (pos < text.length || out.length === 0) out.push({ kind: "text", text: text.slice(pos) });
  return out;
}

export function postA11yLabel(p: {
  sender: { name: string; place: ChatPlace; tag: string | null };
  localTime: string;
  text: string | null;
  removed: boolean;
  edited: boolean;
}): string {
  const head = `${p.sender.name}, ${chatTagLabel(p.sender)}, ${timeLabel(p.localTime)}: `;
  if (p.removed) return `${head}Message removed`;
  return `${head}${p.text ?? ""}${p.edited ? ", edited" : ""}`;
}

const EMOJI_NAME: Record<ChatEmoji, string> = {
  thumbs_up: "Thumbs up",
  heart: "Heart",
  laugh: "Laughing",
  wow: "Surprised",
  sad: "Sad",
  pray: "Praying hands",
};

export function reactionA11yLabel(r: { emoji: ChatEmoji; count: number; mine: boolean }): string {
  return `${EMOJI_NAME[r.emoji]}, ${r.count}${r.mine ? ", including you" : ""}`;
}

/** The notice sentence for the four chat kinds. */
export function chatNoticeSentence(
  kind: ChatNoticeKind,
  params: { orgName: string; teamName: string },
): string {
  return kind === "admin_chat_post_reported"
    ? `A message in ${possessive(params.teamName)} team chat was reported.`
    : `${possessive(params.orgName)} admins looked at the message you reported.`;
}
