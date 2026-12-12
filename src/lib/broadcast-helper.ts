import path from "path";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import type { AnyMessageContent, WASocket } from "@whiskeysockets/baileys";
import { validateExternalUrl } from "./url-security";
import { isAdmin } from "./api-auth";
import { prisma } from "./prisma";

const TEMPLATE_MEDIA_PREFIX = "/api/templates/media/";

export interface BroadcastRecipientInput {
    jid: string;
    name?: string | null;
}

export interface BroadcastErrorItem {
    jid: string;
    name?: string;
    error: string;
}

// Track active broadcast jobs in memory for instant cancellation
const activeBroadcastJobs = new Map<string, { cancelled: boolean }>();

export function cancelBroadcastJob(broadcastId: string): boolean {
    const job = activeBroadcastJobs.get(broadcastId);
    if (!job) return false;
    job.cancelled = true;
    return true;
}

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
 * Replace `{name}` placeholders in a message/caption for a specific recipient.
 */
export function personalizeMessage(template: string | null | undefined, name?: string | null): string | undefined {
    const trimmed = template?.trim();
    if (!trimmed) return undefined;
    const cleanName = name?.trim() || "";
    return trimmed
        .replace(/\{name\}/gi, cleanName)
        .replace(/ {2,}/g, " ")
        .trim();
}

/**
 * Build the WhatsApp message payloads for a broadcast (supports text + image + video in one template).
 */
export function buildBroadcastPayloads(options: {
    message?: string | null;
    imageBuffer?: Buffer | null;
    videoBuffer?: Buffer | null;
    recipientName?: string | null;
}): AnyMessageContent[] {
    const caption = personalizeMessage(options.message, options.recipientName);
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

export function normalizeRecipients(
    rawList: Array<string | BroadcastRecipientInput>
): Array<{ jid: string; name?: string }> {
    const seen = new Set<string>();
    const result: Array<{ jid: string; name?: string }> = [];

    for (const item of rawList) {
        const rawJid = typeof item === "string" ? item : item.jid;
        const jid = normalizeRecipientJid(rawJid);
        if (!jid || seen.has(jid)) continue;
        seen.add(jid);
        const name = typeof item === "string" ? undefined : item.name?.trim() || undefined;
        result.push({ jid, name });
    }

    return result;
}

async function sleepInterruptible(ms: number, job: { cancelled: boolean }) {
    const step = 300;
    let elapsed = 0;
    while (elapsed < ms) {
        if (job.cancelled) return;
        await new Promise((r) => setTimeout(r, Math.min(step, ms - elapsed)));
        elapsed += step;
    }
}

/**
 * Start a background broadcast loop with cancel support, personalization, and DB history tracking.
 */
export function startBroadcastJob(options: {
    broadcastId?: string;
    socket: WASocket;
    sessionId: string;
    userId?: string;
    templateName?: string | null;
    recipients: Array<string | BroadcastRecipientInput>;
    message?: string | null;
    imageUrl?: string | null;
    videoUrl?: string | null;
    imageBuffer?: Buffer | null;
    videoBuffer?: Buffer | null;
    payloads?: AnyMessageContent[];
    delay?: number;
}): string {
    const {
        socket,
        sessionId,
        userId,
        templateName,
        message,
        imageUrl,
        videoUrl,
        imageBuffer,
        videoBuffer,
        delay = 2000,
    } = options;

    const recipients = normalizeRecipients(options.recipients);
    const io = (global as any).io;
    const broadcastId = options.broadcastId || `bc_${Date.now()}`;
    const total = recipients.length;
    const startedAt = new Date();
    const jobState = { cancelled: false };
    activeBroadcastJobs.set(broadcastId, jobState);

    if (userId) {
        prisma.broadcastHistory
            .upsert({
                where: { broadcastId },
                update: {
                    status: "RUNNING",
                    total,
                    sent: 0,
                    failed: 0,
                    startedAt,
                },
                create: {
                    broadcastId,
                    userId,
                    sessionId,
                    templateName: templateName || null,
                    message: message?.trim() || null,
                    imageUrl: imageUrl || null,
                    videoUrl: videoUrl || null,
                    recipients: recipients as any,
                    delay,
                    total,
                    sent: 0,
                    failed: 0,
                    status: "RUNNING",
                    startedAt,
                },
            })
            .catch((e) => console.error("Failed to record broadcast history start:", e));
    }

    if (io) {
        io.to(sessionId).emit("broadcast.progress", {
            broadcastId,
            status: "running",
            total,
            sent: 0,
            failed: 0,
            current: null,
            startedAt: startedAt.toISOString(),
        });
    }

    (async () => {
        let sent = 0;
        let failed = 0;
        const errors: BroadcastErrorItem[] = [];

        try {
            for (let i = 0; i < recipients.length; i++) {
                if (jobState.cancelled) break;

                const recipient = recipients[i];
                const perRecipientPayloads =
                    options.payloads ??
                    buildBroadcastPayloads({
                        message,
                        imageBuffer,
                        videoBuffer,
                        recipientName: recipient.name,
                    });

                try {
                    for (let p = 0; p < perRecipientPayloads.length; p++) {
                        if (jobState.cancelled) break;
                        await socket.sendMessage(recipient.jid, perRecipientPayloads[p]);
                        if (p < perRecipientPayloads.length - 1) {
                            await sleepInterruptible(800, jobState);
                        }
                    }
                    if (!jobState.cancelled) {
                        sent++;
                    }
                } catch (e: any) {
                    failed++;
                    errors.push({
                        jid: recipient.jid,
                        name: recipient.name,
                        error: e?.message || "Unknown error",
                    });
                    console.error(`Failed to send broadcast to ${recipient.jid}`, e);
                }

                if (io && !jobState.cancelled) {
                    io.to(sessionId).emit("broadcast.progress", {
                        broadcastId,
                        status: "running",
                        total,
                        sent,
                        failed,
                        current: recipient.jid,
                        progress: Math.round(((sent + failed) / Math.max(total, 1)) * 100),
                    });
                }

                if (i < recipients.length - 1 && !jobState.cancelled) {
                    const baseDelay = delay || 2000;
                    const randomDelay = baseDelay + Math.floor(Math.random() * (baseDelay * 0.5));
                    await sleepInterruptible(randomDelay, jobState);
                }
            }
        } finally {
            activeBroadcastJobs.delete(broadcastId);
        }

        const finalStatus = jobState.cancelled ? "cancelled" : "completed";
        const dbStatus = jobState.cancelled ? "CANCELLED" : "COMPLETED";
        const completedAt = new Date();

        if (userId) {
            prisma.broadcastHistory
                .update({
                    where: { broadcastId },
                    data: {
                        status: dbStatus,
                        sent,
                        failed,
                        errors: errors as any,
                        completedAt,
                    },
                })
                .catch((e) => console.error("Failed to update broadcast history:", e));
        }

        if (io) {
            io.to(sessionId).emit("broadcast.progress", {
                broadcastId,
                status: finalStatus,
                total,
                sent,
                failed,
                errors,
                progress: jobState.cancelled
                    ? Math.round(((sent + failed) / Math.max(total, 1)) * 100)
                    : 100,
                completedAt: completedAt.toISOString(),
            });
        }
        console.log(`Broadcast ${broadcastId} ${finalStatus}: ${sent} sent, ${failed} failed out of ${total}`);
    })();

    return broadcastId;
}
