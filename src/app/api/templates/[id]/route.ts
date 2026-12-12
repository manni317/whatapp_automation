import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, isAdmin } from "@/lib/api-auth";
import { z } from "zod";
import path from "path";
import { unlink } from "fs/promises";
import { existsSync } from "fs";

const updateTemplateSchema = z.object({
    name: z.string().trim().min(1, "Template name is required").max(100).optional(),
    message: z.string().optional().nullable(),
    imageUrl: z.string().optional().nullable(),
    videoUrl: z.string().optional().nullable(),
});

const TEMPLATE_MEDIA_PREFIX = "/api/templates/media/";

async function deleteUnusedTemplateFile(url: string | null | undefined) {
    if (!url || !url.startsWith(TEMPLATE_MEDIA_PREFIX)) return;
    const filename = url.slice(TEMPLATE_MEDIA_PREFIX.length);
    if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) return;

    const stillReferenced = await prisma.broadcastTemplate.count({
        where: {
            OR: [{ imageUrl: url }, { videoUrl: url }],
        },
    });
    if (stillReferenced > 0) return;

    const filePath = path.join(process.cwd(), "data", "templates", filename);
    if (existsSync(filePath)) {
        await unlink(filePath).catch(() => {});
    }
}

/**
 * PATCH /api/templates/[id] — Update an existing broadcast template.
 */
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const { id } = await params;
        const existing = await prisma.broadcastTemplate.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ status: false, message: "Template not found", error: "Template not found" }, { status: 404 });
        }

        if (existing.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const body = await request.json();
        const parsed = updateTemplateSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ status: false, message: "Validation error", error: parsed.error.flatten() }, { status: 400 });
        }

        const nextName = parsed.data.name ?? existing.name;
        const nextMsg = parsed.data.message !== undefined ? (parsed.data.message?.trim() || null) : existing.message;
        const nextImg = parsed.data.imageUrl !== undefined ? (parsed.data.imageUrl?.trim() || null) : existing.imageUrl;
        const nextVid = parsed.data.videoUrl !== undefined ? (parsed.data.videoUrl?.trim() || null) : existing.videoUrl;

        if (!nextMsg && !nextImg && !nextVid) {
            return NextResponse.json(
                { status: false, message: "Template must have a message, image, or video", error: "Empty template" },
                { status: 400 }
            );
        }

        const updated = await prisma.broadcastTemplate.update({
            where: { id },
            data: {
                name: nextName,
                message: nextMsg,
                imageUrl: nextImg,
                videoUrl: nextVid,
            },
        });

        if (existing.imageUrl && existing.imageUrl !== nextImg) {
            await deleteUnusedTemplateFile(existing.imageUrl);
        }
        if (existing.videoUrl && existing.videoUrl !== nextVid) {
            await deleteUnusedTemplateFile(existing.videoUrl);
        }

        return NextResponse.json({ status: true, message: "Template updated", data: updated });
    } catch (error) {
        console.error("Failed to update broadcast template:", error);
        return NextResponse.json({ status: false, message: "Failed to update template", error: "Failed to update template" }, { status: 500 });
    }
}

/**
 * DELETE /api/templates/[id] — Delete a broadcast template.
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
        const existing = await prisma.broadcastTemplate.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ status: false, message: "Template not found", error: "Template not found" }, { status: 404 });
        }

        if (existing.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        await prisma.broadcastTemplate.delete({ where: { id } });

        await deleteUnusedTemplateFile(existing.imageUrl);
        await deleteUnusedTemplateFile(existing.videoUrl);

        return NextResponse.json({ status: true, message: "Template deleted" });
    } catch (error) {
        console.error("Failed to delete broadcast template:", error);
        return NextResponse.json({ status: false, message: "Failed to delete template", error: "Failed to delete template" }, { status: 500 });
    }
}
