/** TanStack Query keys. One place, so cache surgery (404 on a child) finds everything. */
export const queryKeys = {
  me: ["me"] as const,
  children: ["children"] as const,
  child: (childId: string) => ["children", childId] as const,
  childActivity: (childId: string) => ["children", childId, "activity"] as const,
  notices: ["notices"] as const,
  notice: (noticeId: string) => ["notices", noticeId] as const,
  acceptance: (inviteId: string) => ["invites", inviteId, "acceptance"] as const,
};
