import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireApiEditor } from "@/lib/api-auth";
import { requireUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkSequenceChange } from "@/lib/outreach-guard";
import { writebackContentStatus, writebackSequenceStatus } from "@/lib/writeback";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = requireApiEditor(req as Request);
  if (auth) return auth;
  const actor = requireUser(req as Request);
  const body = await req.json().catch(() => null);
  const { id, type, action } = (body ?? {}) as { id?: unknown; type?: unknown; action?: unknown };

  if (typeof id !== "string" || !id || (type !== "content" && type !== "email") || (action !== "approve" && action !== "reject")) {
    return NextResponse.json({ error: "Missing or invalid id, type, or action" }, { status: 400 });
  }

  const db = getDb();
  let changes = 0;

  if (type === "content") {
    const newStatus = action === "approve" ? "ready" : "rejected";
    changes = db.prepare("UPDATE content_posts SET status = ? WHERE id = ? AND status = ?")
      .run(newStatus, id, "pending_approval").changes;
    if (changes) writebackContentStatus(id, newStatus);
  } else {
    const newStatus = action === "approve" ? "approved" : "cancelled";
    const refusal = checkSequenceChange(id, newStatus);
    if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

    changes = db.prepare("UPDATE sequences SET status = ? WHERE id = ? AND status = ?")
      .run(newStatus, id, "pending_approval").changes;
    if (changes) writebackSequenceStatus(id, newStatus);
  }

  if (!changes) {
    return NextResponse.json({ error: "This item is not waiting for approval" }, { status: 409 });
  }

  db.prepare("INSERT INTO activity_log (ts, action, detail, result) VALUES (datetime('now'), ?, ?, ?)")
    .run(
      action === "approve" ? "approve" : "reject",
      `${action === "approve" ? "Approved" : "Rejected"} ${type}: ${id}` ,
      action === "approve" ? "Moved to ready/approved" : "Rejected/cancelled",
    );

  logAudit({
    actor,
    action: "automation.approval",
    target: `${type}:${id}`,
    detail: { action },
  });
  return NextResponse.json({ ok: true, id, action });
}
