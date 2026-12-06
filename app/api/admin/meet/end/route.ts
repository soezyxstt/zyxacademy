import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { hasPeran } from "@/lib/auth/authorization";
import { endGoogleMeetActiveConference } from "@/lib/google-meet";
import { googleOperationError } from "@/lib/google-operation-error";

export async function POST(req: Request) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user || !(await hasPeran(session.user.id, "admin"))) {
      return NextResponse.json({ error: "Unauthorized. Admin role required." }, { status: 403 });
    }

    const { spaceName } = await req.json();
    if (!spaceName) {
      return NextResponse.json({ error: "spaceName is required" }, { status: 400 });
    }

    const result = await endGoogleMeetActiveConference(spaceName);
    return NextResponse.json({ success: true, alreadyEnded: result.alreadyEnded });
  } catch (error) {
    console.error("Failed to end Google Meet active conference", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "Failed to end active conference", code: googleOperationError(error) },
      { status: 500 },
    );
  }
}
