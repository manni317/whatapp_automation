import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, isAdmin } from "@/lib/api-auth";
import { z } from "zod";

const updateListSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    contacts: z.string().trim().min(1).optional(),
});

/**
 * PATCH /api/recipient-lists/[id] — Update a saved recipient list.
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
        const existing = await prisma.recipientList.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ status: false, message: "List not found", error: "List not found" }, { status: 404 });
        }
        if (existing.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        const body = await request.json();
        const parsed = updateListSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ status: false, message: "Validation error", error: parsed.error.flatten() }, { status: 400 });
        }

        const updated = await prisma.recipientList.update({
            where: { id },
            data: {
                name: parsed.data.name ?? existing.name,
                contacts: parsed.data.contacts ?? existing.contacts,
            },
        });

        return NextResponse.json({ status: true, message: "List updated", data: updated });
    } catch (error) {
        console.error("Failed to update recipient list:", error);
        return NextResponse.json({ status: false, message: "Failed to update list", error: "Failed to update list" }, { status: 500 });
    }
}

/**
 * DELETE /api/recipient-lists/[id] — Delete a saved recipient list.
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
        const existing = await prisma.recipientList.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ status: false, message: "List not found", error: "List not found" }, { status: 404 });
        }
        if (existing.userId !== user.id && !isAdmin(user.role)) {
            return NextResponse.json({ status: false, message: "Forbidden", error: "Forbidden" }, { status: 403 });
        }

        await prisma.recipientList.delete({ where: { id } });
        return NextResponse.json({ status: true, message: "List deleted" });
    } catch (error) {
        console.error("Failed to delete recipient list:", error);
        return NextResponse.json({ status: false, message: "Failed to delete list", error: "Failed to delete list" }, { status: 500 });
    }
}
