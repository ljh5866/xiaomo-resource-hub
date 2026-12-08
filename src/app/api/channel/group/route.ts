import { ensureMember, groupInfo, listMembers, muteRemain } from "@/lib/channel/store";
import { resolveViewer } from "@/lib/channel/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/channel/group —— 群信息 + 成员 + 我的状态 */
export async function GET(req: Request) {
  const viewer = await resolveViewer(req);
  const info = groupInfo();
  if (!viewer) {
    return Response.json({ ok: true, group: info, members: [], me: null });
  }
  const member = ensureMember(viewer);
  const remain = muteRemain(member?.muted_until);
  return Response.json({
    ok: true,
    group: info,
    members: listMembers(100),
    me: {
      id: viewer.id,
      name: viewer.name,
      official: viewer.official,
      mutedMs: remain,
    },
  });
}
