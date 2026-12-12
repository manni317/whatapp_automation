import { NextResponse, NextRequest } from "next/server";
import { waManager } from "@/modules/whatsapp/manager";
import { canAccessSession } from "@/lib/api-auth";
import { enforceApiQuota } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import {
    buildBroadcastPayloads,
    loadBroadcastMediaBuffer,
    normalizeRecipients,
    startBroadcastJob,
} from "@/lib/broadcast-helper";
import { broadcastRecipientSchema } from "@/lib/validations";
import { z } from "zod";

const broadcastBodySchema = z.object({
    recipients: z.array(broadcastRecipientSchema).min(1),
    templateName: z.string().optional().nullable(),
    message: z.string().optional().nullable(),
    imageUrl: z.string().optional().nullable(),
    videoUrl: z.string().optional().nullable(),
    delay: z.number().min(500).max(60000).optional(),
    scheduledAt: z.string().optional().nullable(),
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

        const { recipients, templateName, message, imageUrl, videoUrl, delay, scheduledAt } = parseResult.data;

        const canAccess = await canAccessSession(user.id, user.role, sessionId);
        if (!canAccess) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const normalizedRecipients = normalizeRecipients(recipients);
        if (normalizedRecipients.length === 0) {
            return NextResponse.json({ status: false, message: "No valid recipients", error: "No recipients" }, { status: 400 });
        }

        if (!message?.trim() && !imageUrl?.trim() && !videoUrl?.trim()) {
            return NextResponse.json(
                { status: false, message: "Message, image, or video is required", error: "Empty broadcast" },
                { status: 400 }
            );
        }

        // Handle scheduled broadcast
        if (scheduledAt) {
            const sendDate = new Date(scheduledAt);
            if (isNaN(sendDate.getTime())) {
                return NextResponse.json({ status: false, message: "Invalid schedule date", error: "Invalid date" }, { status: 400 });
            }
            if (sendDate.getTime() > Date.now() + 10_000) {
                const broadcastId = `bc_${Date.now()}`;
                await prisma.broadcastHistory.create({
                    data: {
                        broadcastId,
                        userId: user.id,
                        sessionId,
                        templateName: templateName || null,
                        message: message?.trim() || null,
                        imageUrl: imageUrl?.trim() || null,
                        videoUrl: videoUrl?.trim() || null,
                        recipients: normalizedRecipients as any,
                        delay: delay || 2000,
                        total: normalizedRecipients.length,
                        status: "SCHEDULED",
                        scheduledAt: sendDate,
                    },
                });
                return NextResponse.json({
                    status: true,
                    scheduled: true,
                    message: "Broadcast scheduled",
                    data: { broadcastId, total: normalizedRecipients.length, scheduledAt: sendDate.toISOString() },
                });
            }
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

        // Validate at least one payload can be built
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
