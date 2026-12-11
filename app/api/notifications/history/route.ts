/**
 * GET /api/notifications/history
 *
 * Returns paginated notification records for the authenticated user.
 * Admin users may optionally fetch any user's history via ?userId=.
 *
 * Query params:
 * - page (default: 1)
 * - limit (default: 20, max: 100)
 * - tapId (own inbox only, returns the visible notification ID and destination)
 * - userId (admin only ; fetch another user's history)
 */

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { eq, desc, and, gte, sql } from "drizzle-orm";
import { getAccessibleDiscussionChannels, getDiscussionActor } from "@/lib/discussions/access";
import { notificationVisibility } from "@/lib/notifications/discussion-history";
import { discussionNotificationLink } from "@/lib/notifications/templates";
import { quietHoursEnd } from "@/lib/notifications/quiet-hours";

function notificationUrl(row: Pick<typeof notifications.$inferSelect, "type" | "metadata">): string | null {
  const metadata = row.metadata;
  if (row.type === "discussion" && typeof metadata?.threadId === "string") {
    return discussionNotificationLink(metadata.threadId, metadata.eventKind === "report",
      typeof metadata.messageId === "string" ? metadata.messageId : undefined);
  }
  return typeof metadata?.url === "string" ? metadata.url : null;
}

export async function GET(req: NextRequest) {
  const reqHeaders = await headers();
  const cookie = reqHeaders.get("cookie");
  const authorization = reqHeaders.get("authorization");
  if (!cookie && !authorization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 1. Authenticate
  const session = await auth.api.getSession({ headers: reqHeaders });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const countOnly = searchParams.get("countOnly") === "true";
  const unreadOnly = searchParams.get("unreadOnly") === "true";
  const sinceRaw = searchParams.get("since");
  const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
  const validSince = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate : null;
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10)));
  const offset = (page - 1) * limit;

  // Admin can query any user's notifications; non-admin can only see their own
  const requestedUserId = searchParams.get("userId");
  let targetUserId: string;

  if (requestedUserId && requestedUserId !== session.user.id) {
    if (session.user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    targetUserId = requestedUserId;
  } else {
    targetUserId = session.user.id;
  }

  const cacheHeaders = {
    "Cache-Control": "private, no-store",
  };

  try {
    if (searchParams.has("tapId")) {
      const id = searchParams.get("tapId") ?? "";
      if (searchParams.getAll("tapId").length !== 1 || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        return NextResponse.json({ error: "Invalid notification ID" }, { status: 400, headers: cacheHeaders });
      }
      if (targetUserId !== session.user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: cacheHeaders });
      }
      const visible = await notificationVisibility(session.user.id, session.user.id, { ids: [id] });
      const [row] = await db.select({ id: notifications.id, type: notifications.type, metadata: notifications.metadata })
        .from(notifications).where(and(eq(notifications.userId, session.user.id), eq(notifications.id, id), visible)).limit(1);
      if (!row) return NextResponse.json({ error: "Not found" }, { status: 404, headers: cacheHeaders });
      const url = notificationUrl(row);
      return NextResponse.json({ id: row.id, url }, { headers: cacheHeaders });
    }
    if (searchParams.get("delivery") === "desktop" && targetUserId === session.user.id) {
      const { getQuietHours } = await import("@/lib/notifications/quiet-delivery");
      if (quietHoursEnd(await getQuietHours(targetUserId))) {
        return NextResponse.json({ notifications: [], quietActive: true, serverTime: new Date().toISOString(), unreadCount: 0, page, limit }, { headers: cacheHeaders });
      }
    }
    // Self countOnly fast path: one aggregate over the unread index, plus a
    // batched accessibility lookup only for channels the unread discussion
    // notifications actually reference. This mirrors notificationVisibility
    // for the owner-as-viewer case without a per-row channel exists probe.
    // Admin reads of another user's history keep the visibility path below.
    if (countOnly && targetUserId === session.user.id) {
      const [summary] = await db
        .select({
          otherCount: sql<number>`count(*) filter (where ${notifications.type} <> 'discussion')::int`,
          channelIds: sql<string[] | null>`array_agg(distinct ${notifications.metadata}->>'channelId') filter (where ${notifications.type} = 'discussion' and ${notifications.metadata}->>'channelId' is not null)`,
        })
        .from(notifications)
        .where(and(eq(notifications.userId, targetUserId), eq(notifications.read, false)));
      const referencedChannelIds = [...new Set(summary?.channelIds ?? [])];
      let discussionCount = 0;
      if (referencedChannelIds.length) {
        let visibleChannelIds: string[] = [];
        try {
          visibleChannelIds = (await getAccessibleDiscussionChannels(targetUserId, { channelIds: referencedChannelIds })).map(row => row.id);
        } catch (error) {
          if (!(error instanceof Error && error.message === "DISCUSSION_UNAVAILABLE")) throw error;
        }
        if (visibleChannelIds.length) {
          let actorRole: string | null = null;
          try {
            actorRole = (await getDiscussionActor(targetUserId)).role;
          } catch (error) {
            if (!(error instanceof Error && error.message === "DISCUSSION_UNAVAILABLE")) throw error;
          }
          if (actorRole) {
            const [row] = await db
              .select({ count: sql<number>`count(*)::int` })
              .from(notifications)
              .where(and(
                eq(notifications.userId, targetUserId),
                eq(notifications.read, false),
                eq(notifications.type, "discussion"),
                sql`${notifications.metadata}->>'channelId' = any(${sql.param(visibleChannelIds)}::text[])`,
                sql`(coalesce(${notifications.metadata}->>'staffOnly', 'false') <> 'true' or ${notifications.metadata}->>'eventKind' = 'report')`,
                actorRole === "admin" ? undefined : sql`coalesce(${notifications.metadata}->>'eventKind', '') <> 'report'`,
              ));
            discussionCount = Number(row?.count ?? 0);
          }
        }
      }
      return NextResponse.json(
        {
          notifications: [],
          unreadCount: Number(summary?.otherCount ?? 0) + discussionCount,
          page: 1,
          limit: 0,
        },
        { headers: cacheHeaders }
      );
    }

    const visibility = await notificationVisibility(targetUserId, session.user.id, { unreadOnly: countOnly });
    const unreadQuery = db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, targetUserId),
          eq(notifications.read, false),
          visibility
        )
      );

    if (countOnly) {
      const [unreadResult] = await unreadQuery;
      return NextResponse.json(
        {
          notifications: [],
          unreadCount: Number(unreadResult?.count ?? 0),
          page: 1,
          limit: 0,
        },
        { headers: cacheHeaders }
      );
    }

    const rowsConditions = [eq(notifications.userId, targetUserId), visibility];
    if (unreadOnly) {
      rowsConditions.push(eq(notifications.read, false));
    }
    if (validSince) {
      rowsConditions.push(gte(notifications.createdAt, validSince));
    }

    const rowsQuery = db
      .select()
      .from(notifications)
      .where(and(...rowsConditions))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit)
      .offset(offset);

    const [rows, unreadResult] = await Promise.all([rowsQuery, unreadQuery]);

    return NextResponse.json(
      {
        notifications: rows.map(row => row.type === "discussion" && typeof row.metadata?.threadId === "string"
          ? { ...row, ...(targetUserId !== session.user.id ? { title: "Discussion update", body: "Discussion activity" } : {}), metadata: { ...row.metadata, url: notificationUrl(row) } }
          : row),
        unreadCount: Number(unreadResult[0]?.count ?? 0),
        page,
        limit,
      },
      { headers: cacheHeaders }
    );
  } catch (err) {
    console.error("[notifications/history] Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
