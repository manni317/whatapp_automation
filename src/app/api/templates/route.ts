import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { z } from "zod";

const createTemplateSchema = z.object({
    name: z.string().trim().min(1, "Template name is required").max(100, "Template name too long"),
    message: z.string().optional().nullable(),
    imageUrl: z.string().optional().nullable(),
    videoUrl: z.string().optional().nullable(),
});

/**
 * GET /api/templates — List saved broadcast templates for the authenticated user.
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const templates = await prisma.broadcastTemplate.findMany({
            where: { userId: user.id },
            orderBy: { updatedAt: "desc" },
        });

        return NextResponse.json({ status: true, data: templates });
    } catch (error) {
        console.error("Failed to fetch broadcast templates:", error);
        return NextResponse.json({ status: false, message: "Failed to fetch templates", error: "Failed to fetch templates" }, { status: 500 });
    }
}

/**
 * POST /api/templates — Save a new broadcast template (text, image, and/or video).
 */
export async function POST(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const body = await request.json();
        const parsed = createTemplateSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ status: false, message: "Validation error", error: parsed.error.flatten() }, { status: 400 });
        }

        const { name, message, imageUrl, videoUrl } = parsed.data;
        const cleanMsg = message?.trim() || null;
        const cleanImg = imageUrl?.trim() || null;
        const cleanVid = videoUrl?.trim() || null;

        if (!cleanMsg && !cleanImg && !cleanVid) {
            return NextResponse.json(
                { status: false, message: "Template must have a message, image, or video", error: "Empty template" },
                { status: 400 }
            );
        }

        const template = await prisma.broadcastTemplate.create({
            data: {
                userId: user.id,
                name,
                message: cleanMsg,
                imageUrl: cleanImg,
                videoUrl: cleanVid,
            },
        });

        return NextResponse.json({ status: true, message: "Template saved", data: template }, { status: 201 });
    } catch (error) {
        console.error("Failed to create broadcast template:", error);
        return NextResponse.json({ status: false, message: "Failed to save template", error: "Failed to save template" }, { status: 500 });
    }
}
