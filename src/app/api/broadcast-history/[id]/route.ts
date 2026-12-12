import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, isAdmin } from "@/lib/api-auth";
import { cancelBroadcastJob } from "@/lib/broadcast-helper";

/**
 * DELETE /api/broadcast-history/[id] — Delete or cancel a broadcast history/scheduled entry.
 */
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const { id } = await params;
        const existing = await prisma.broadcastHistory.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ status: false, message: "History not found", error: "History not found" }, { status: 404 });
        }
        if (existing.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        if (existing.status === "RUNNING") {
            cancelBroadcastJob(existing.broadcastId);
        }

        await prisma.broadcastHistory.delete({ where: { id } });
        return NextResponse.json({ status: true, message: "Broadcast entry removed" });
    } catch (error) {
        console.error("Failed to delete broadcast history:", error);
        return NextResponse.json({ status: false, message: "Failed to delete history", error: "Failed to delete history" }, { status: 500 });
    }
}
