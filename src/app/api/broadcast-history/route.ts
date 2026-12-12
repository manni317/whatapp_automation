import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/api-auth";

/**
 * GET /api/broadcast-history — List recent broadcast runs and scheduled broadcasts for the user.
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const sessionId = request.nextUrl.searchParams.get("sessionId");
        const histories = await prisma.broadcastHistory.findMany({
            where: {
                userId: user.id,
                ...(sessionId ? { sessionId } : {}),
            },
            orderBy: { createdAt: "desc" },
            take: 30,
        });

        return NextResponse.json({ status: true, data: histories });
    } catch (error) {
        console.error("Failed to fetch broadcast history:", error);
        return NextResponse.json({ status: false, message: "Failed to fetch history", error: "Failed to fetch history" }, { status: 500 });
    }
}
