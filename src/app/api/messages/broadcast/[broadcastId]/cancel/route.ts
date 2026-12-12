import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, isAdmin } from "@/lib/api-auth";
import { cancelBroadcastJob } from "@/lib/broadcast-helper";

/**
 * POST /api/messages/broadcast/[broadcastId]/cancel — Cancel an active or scheduled broadcast.
 */
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ broadcastId: string }> }
) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const { broadcastId } = await params;
        const history = await prisma.broadcastHistory.findUnique({
            where: { broadcastId },
        });

        if (history && history.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const cancelledInMemory = cancelBroadcastJob(broadcastId);

        if (history && history.status === "SCHEDULED") {
            await prisma.broadcastHistory.update({
                where: { broadcastId },
                data: { status: "CANCELLED", completedAt: new Date() },
            });
            return NextResponse.json({ status: true, message: "Scheduled broadcast cancelled" });
        }

        if (cancelledInMemory) {
            return NextResponse.json({ status: true, message: "Broadcast cancellation requested" });
        }

        return NextResponse.json(
            { status: false, message: "Broadcast is not currently running", error: "Not running" },
            { status: 404 }
        );
    } catch (error) {
        console.error("Failed to cancel broadcast:", error);
        return NextResponse.json({ status: false, message: "Failed to cancel broadcast", error: "Failed to cancel broadcast" }, { status: 500 });
    }
}
