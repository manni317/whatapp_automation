import { NextResponse, NextRequest } from "next/server";
import { waManager } from "@/modules/whatsapp/manager";
import { canAccessSession } from "@/lib/api-auth";
import { enforceApiQuota } from "@/lib/rate-limit";
import { buildBroadcastPayloads, loadBroadcastMediaBuffer, startBroadcastJob } from "@/lib/broadcast-helper";
import { z } from "zod";

const broadcastBodySchema = z.object({
    recipients: z.array(z.string()).min(1),
    message: z.string().optional().nullable(),
    imageUrl: z.string().optional().nullable(),
    videoUrl: z.string().optional().nullable(),
    delay: z.number().min(500).max(60000).optional(),
});

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ sessionId: string }> }
) {
    try {
        const gate = await enforceApiQuota(request, "broadcast");
        if (gate.error) return gate.error;
        const { user } = gate;

        const { sessionId } = await params;
        const body = await request.json();

        const parseResult = broadcastBodySchema.safeParse(body);
        if (!parseResult.success) {
            return NextResponse.json({ error: parseResult.error.flatten() }, { status: 400 });
        }

        const { recipients, message, imageUrl, videoUrl, delay } = parseResult.data;

        const canAccess = await canAccessSession(user.id, user.role, sessionId);
        if (!canAccess) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const instance = waManager.getInstance(sessionId);
        if (!instance?.socket) {
            return NextResponse.json({ status: false, message: "Session not ready", error: "Session not ready" }, { status: 503 });
        }

        let imageBuffer: Buffer | null = null;
        let videoBuffer: Buffer | null = null;
        try {
            [imageBuffer, videoBuffer] = await Promise.all([
                loadBroadcastMediaBuffer(imageUrl, user.id, user.role),
                loadBroadcastMediaBuffer(videoUrl, user.id, user.role),
            ]);
        } catch (mediaErr: any) {
            return NextResponse.json(
                { status: false, message: mediaErr?.message || "Failed to load media", error: "Media error" },
                { status: 400 }
            );
        }

        const payloads = buildBroadcastPayloads({ message, imageBuffer, videoBuffer });
        if (payloads.length === 0) {
            return NextResponse.json(
                { status: false, message: "Message, image, or video is required", error: "Empty broadcast" },
                { status: 400 }
            );
        }

        const broadcastId = startBroadcastJob({
            socket: instance.socket,
            sessionId,
            recipients,
            payloads,
            delay,
        });

        return NextResponse.json({ status: true, message: "Broadcast started", data: { broadcastId, total: recipients.length } });
    } catch (e) {
        console.error("Broadcast error", e);
        return NextResponse.json({ status: false, message: "Failed to start broadcast", error: "Failed to start broadcast" }, { status: 500 });
    }
}
