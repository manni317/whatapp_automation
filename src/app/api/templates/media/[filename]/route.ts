import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { existsSync } from "fs";
import { getAuthenticatedUser, isAdmin } from "@/lib/api-auth";

function getTemplateMediaDir() {
    return path.join(process.cwd(), "data", "templates");
}

const CONTENT_TYPES: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".3gp": "video/3gpp",
    ".mkv": "video/x-matroska",
};

/**
 * GET /api/templates/media/[filename] — Serve saved template image/video.
 */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ filename: string }> }
) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const { filename } = await params;

        if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
            return NextResponse.json({ status: false, message: "Invalid filename", error: "Invalid filename" }, { status: 400 });
        }

        // Verify ownership: filename format is tpl-{userId}-{timestamp}-{rand}.{ext}
        const safeUserId = user.id.replace(/[^a-zA-Z0-9_-]/g, "");
        if (!isAdmin(user.role) && !filename.startsWith(`tpl-${safeUserId}-`)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const dir = getTemplateMediaDir();
        const filePath = path.join(dir, filename);
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(path.resolve(dir))) {
            return NextResponse.json({ status: false, message: "Access denied", error: "Access denied" }, { status: 403 });
        }

        if (!existsSync(filePath)) {
            return NextResponse.json({ status: false, message: "File not found", error: "File not found" }, { status: 404 });
        }

        const fileBuffer = await readFile(filePath);
        const ext = path.extname(filename).toLowerCase();
        const contentType = CONTENT_TYPES[ext] || "application/octet-stream";

        return new NextResponse(fileBuffer, {
            status: 200,
            headers: {
                "Content-Type": contentType,
                "Content-Disposition": `inline; filename="${filename}"`,
                "Cache-Control": "private, max-age=86400",
            },
        });
    } catch (error) {
        console.error("Failed to serve template media:", error);
        return NextResponse.json({ status: false, message: "Failed to read file", error: "Failed to read file" }, { status: 500 });
    }
}
