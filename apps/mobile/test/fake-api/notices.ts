/** /v1/notices*: list, read one, mark read. */
import { fail, noContent, ok, type RouteTable } from "./engine";

export function installNotices(t: RouteTable): void {
  t.route("GET", "/v1/notices", ({ world }) =>
    // The real list is newest first; `sort` is stable, so equal times keep the seeded order.
    ok({
      items: [...world.notices].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      nextCursor: null,
    }),
  );
  t.route("GET", "/v1/notices/:noticeId", ({ world, params }) => {
    const n = world.notices.find((x) => x.id === params.noticeId);
    return n ? ok(n) : fail(404, "not_found");
  });
  t.route("POST", "/v1/notices/:noticeId/read", ({ world, params }) => {
    const n = world.notices.find((x) => x.id === params.noticeId);
    if (!n) return fail(404, "not_found");
    world.notices = world.notices.map((x) =>
      x.id === n.id ? { ...x, readAt: x.readAt ?? new Date().toISOString() } : x,
    );
    return noContent();
  });
}
