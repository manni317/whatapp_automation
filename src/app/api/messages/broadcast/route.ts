import { NextResponse, NextRequest } from "next/server";
import { waManager } from "@/modules/whatsapp/manager";
import { broadcastSchema } from "@/lib/validations";
import { canAccessSession } from "@/lib/api-auth";
import { enforceApiQuota } from "@/lib/rate-limit";
import {
    buildBroadcastPayloads,
    loadBroadcastMediaBuffer,
    normalizeRecipients,
    startBroadcastJob,
} from "@/lib/broadcast-helper";

/**
 * @deprecated This endpoint is deprecated. Use POST /api/messages/{sessionId}/broadcast instead.
 */
export async function POST(request: NextRequest) {
    console.warn("[DEPRECATED] POST /api/messages/broadcast is deprecated. Use POST /api/messages/{sessionId}/broadcast instead.");
    try {
        const gate = await enforceApiQuota(request, "broadcast");
        if (gate.error) return gate.error;
        const { user } = gate;

        const body = await request.json();
        const parseResult = broadcastSchema.safeParse(body);
        if (!parseResult.success) {
            return NextResponse.json({ error: parseResult.error.flatten() }, { status: 400 });
        }

        const { sessionId, recipients, templateName, message, imageUrl, videoUrl, delay } = parseResult.data;

        const canAccess = await canAccessSession(user.id, user.role, sessionId);
        if (!canAccess) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const instance = waManager.getInstance(sessionId);
        if (!instance?.socket) {
            return NextResponse.json({ status: false, message: "Session not ready", error: "Session not ready" }, { status: 503 });
        }

        const normalizedRecipients = normalizeRecipients(recipients);
        if (normalizedRecipients.length === 0) {
            return NextResponse.json({ status: false, message: "No valid recipients", error: "No recipients" }, { status: 400 });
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

        const samplePayloads = buildBroadcastPayloads({ message, imageBuffer, videoBuffer });
        if (samplePayloads.length === 0) {
            return NextResponse.json(
                { status: false, message: "Message, image, or video is required", error: "Empty broadcast" },
                { status: 400 }
            );
        }

        const broadcastId = startBroadcastJob({
            socket: instance.socket,
            sessionId,
            userId: user.id,
            templateName,
            recipients: normalizedRecipients,
            message,
            imageUrl,
            videoUrl,
            imageBuffer,
            videoBuffer,
            delay,
        });

        return NextResponse.json({
            status: true,
            message: "Broadcast started",
            data: { broadcastId, total: normalizedRecipients.length },
        });
    } catch (e) {
        console.error("Broadcast error", e);
        return NextResponse.json({ status: false, message: "Failed to start broadcast", error: "Failed to start broadcast" }, { status: 500 });
    }
}
