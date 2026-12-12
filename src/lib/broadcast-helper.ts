import path from "path";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import type { AnyMessageContent, WASocket } from "@whiskeysockets/baileys";
import { validateExternalUrl } from "./url-security";
import { isAdmin } from "./api-auth";

const TEMPLATE_MEDIA_PREFIX = "/api/templates/media/";

/**
 * Load a media buffer once from either a local template media path or a validated external URL.
 */
export async function loadBroadcastMediaBuffer(
    url: string | null | undefined,
    userId: string,
    userRole: string
): Promise<Buffer | null> {
    const trimmed = url?.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith(TEMPLATE_MEDIA_PREFIX)) {
        const filename = trimmed.slice(TEMPLATE_MEDIA_PREFIX.length);
        if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
            throw new Error("Invalid template media filename");
        }

        const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, "");
        if (!isAdmin(userRole) && !filename.startsWith(`tpl-${safeUserId}-`)) {
            throw new Error("Forbidden template media access");
        }

        const dir = path.join(process.cwd(), "data", "templates");
        const filePath = path.join(dir, filename);
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(path.resolve(dir))) {
            throw new Error("Invalid media path");
        }
        if (!existsSync(filePath)) {
            throw new Error("Template media file not found on disk");
        }

        return readFile(filePath);
    }

    const check = validateExternalUrl(trimmed);
    if (!check.valid) {
        throw new Error(check.reason || "Invalid media URL");
    }

    const res = await fetch(trimmed);
    if (!res.ok) {
        throw new Error(`Failed to fetch media: ${res.status} ${res.statusText}`);
    }
    return Buffer.from(await res.arrayBuffer());
}

/**
 * Build the WhatsApp message payloads for a broadcast (supports text + image + video in one template).
 */
export function buildBroadcastPayloads(options: {
    message?: string | null;
    imageBuffer?: Buffer | null;
    videoBuffer?: Buffer | null;
}): AnyMessageContent[] {
    const caption = options.message?.trim() || undefined;
    const payloads: AnyMessageContent[] = [];

    if (options.imageBuffer && options.videoBuffer) {
        payloads.push({ image: options.imageBuffer, caption });
        payloads.push({ video: options.videoBuffer });
    } else if (options.imageBuffer) {
        payloads.push({ image: options.imageBuffer, caption });
    } else if (options.videoBuffer) {
        payloads.push({ video: options.videoBuffer, caption });
    } else if (caption) {
        payloads.push({ text: caption });
    }

    return payloads;
}

export function normalizeRecipientJid(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.includes("@")) return trimmed;
    let digits = trimmed.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("0")) {
        digits = digits.slice(1);
    }
    if (digits.length === 10) {
        digits = `91${digits}`;
    }
    return digits ? `${digits}@s.whatsapp.net` : "";
}

/**
 * Start a background broadcast loop and emit `broadcast.progress` Socket.IO events.
 */
export function startBroadcastJob(options: {
    socket: WASocket;
    sessionId: string;
    recipients: string[];
    payloads: AnyMessageContent[];
    delay?: number;
}): string {
    const { socket, sessionId, payloads, delay = 2000 } = options;
    const recipients = options.recipients.map(normalizeRecipientJid).filter(Boolean);
    const io = (global as any).io;
    const broadcastId = `bc_${Date.now()}`;
    const total = recipients.length;

    if (io) {
        io.to(sessionId).emit("broadcast.progress", {
            broadcastId,
            status: "running",
            total,
            sent: 0,
            failed: 0,
            current: null,
            startedAt: new Date().toISOString(),
        });
    }

    (async () => {
        let sent = 0;
        let failed = 0;
        const errors: { jid: string; error: string }[] = [];

        for (let i = 0; i < recipients.length; i++) {
            const jid = recipients[i];
            try {
                for (let p = 0; p < payloads.length; p++) {
                    await socket.sendMessage(jid, payloads[p]);
                    if (p < payloads.length - 1) {
                        await new Promise((r) => setTimeout(r, 800));
                    }
                }
                sent++;
            } catch (e: any) {
                failed++;
                errors.push({ jid, error: e?.message || "Unknown error" });
                console.error(`Failed to send broadcast to ${jid}`, e);
            }

            if (io) {
                io.to(sessionId).emit("broadcast.progress", {
                    broadcastId,
                    status: "running",
                    total,
                    sent,
                    failed,
                    current: jid,
                    progress: Math.round(((sent + failed) / total) * 100),
                });
            }

            if (i < recipients.length - 1) {
                const baseDelay = delay || 2000;
                const randomDelay = baseDelay + Math.floor(Math.random() * (baseDelay * 0.5));
                await new Promise((r) => setTimeout(r, randomDelay));
            }
        }

        if (io) {
            io.to(sessionId).emit("broadcast.progress", {
                broadcastId,
                status: "completed",
                total,
                sent,
                failed,
                errors,
                progress: 100,
                completedAt: new Date().toISOString(),
            });
        }
        console.log(`Broadcast ${broadcastId} completed: ${sent} sent, ${failed} failed out of ${total}`);
    })();

    return broadcastId;
}
