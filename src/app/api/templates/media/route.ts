import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getAuthenticatedUser } from "@/lib/api-auth";

const MAX_IMAGE_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_VIDEO_BYTES = 64 * 1024 * 1024; // 64 MB

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
};

const ALLOWED_VIDEO_TYPES: Record<string, string> = {
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "video/3gpp": ".3gp",
    "video/x-matroska": ".mkv",
};

function getTemplateMediaDir() {
    return path.join(process.cwd(), "data", "templates");
}

/**
 * POST /api/templates/media — Upload an image or video for broadcast / template reuse.
 */
export async function POST(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const formData = await request.formData();
        const file = formData.get("file");
        const kind = formData.get("kind"); // "image" | "video"

        if (!file || !(file instanceof File)) {
            return NextResponse.json({ status: false, message: "File is required", error: "File is required" }, { status: 400 });
        }

        const isVideo = kind === "video" || file.type.startsWith("video/");
        const allowedMap = isVideo ? ALLOWED_VIDEO_TYPES : ALLOWED_IMAGE_TYPES;
        const maxSize = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;

        if (file.size === 0) {
            return NextResponse.json({ status: false, message: "Empty file", error: "Empty file" }, { status: 400 });
        }

        if (file.size > maxSize) {
            const maxMb = Math.round(maxSize / (1024 * 1024));
            return NextResponse.json(
                { status: false, message: `File too large (max ${maxMb}MB)`, error: "File too large" },
                { status: 400 }
            );
        }

        let ext = allowedMap[file.type.toLowerCase()];
        if (!ext) {
            const origExt = path.extname(file.name).toLowerCase();
            if (Object.values(allowedMap).includes(origExt)) {
                ext = origExt;
            }
        }

        if (!ext) {
            return NextResponse.json(
                { status: false, message: `Unsupported ${isVideo ? "video" : "image"} format`, error: "Unsupported format" },
                { status: 400 }
            );
        }

        const dir = getTemplateMediaDir();
        await mkdir(dir, { recursive: true });

        const randomId = crypto.randomBytes(6).toString("hex");
        const safeUserId = user.id.replace(/[^a-zA-Z0-9_-]/g, "");
        const filename = `tpl-${safeUserId}-${Date.now()}-${randomId}${ext}`;
        const filePath = path.join(dir, filename);

        const buffer = Buffer.from(await file.arrayBuffer());
        await writeFile(filePath, buffer);

        return NextResponse.json({
            status: true,
            data: {
                url: `/api/templates/media/${filename}`,
                filename,
                mediaType: isVideo ? "video" : "image",
                size: file.size,
            },
        });
    } catch (error) {
        console.error("Failed to upload template media:", error);
        return NextResponse.json({ status: false, message: "Upload failed", error: "Upload failed" }, { status: 500 });
    }
}
