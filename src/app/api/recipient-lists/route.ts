import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { z } from "zod";

const createListSchema = z.object({
    name: z.string().trim().min(1, "List name is required").max(100, "List name too long"),
    contacts: z.string().trim().min(1, "Contacts cannot be empty"),
});

/**
 * GET /api/recipient-lists — List saved recipient lists for the authenticated user.
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const lists = await prisma.recipientList.findMany({
            where: { userId: user.id },
            orderBy: { updatedAt: "desc" },
        });

        return NextResponse.json({ status: true, data: lists });
    } catch (error) {
        console.error("Failed to fetch recipient lists:", error);
        return NextResponse.json({ status: false, message: "Failed to fetch lists", error: "Failed to fetch lists" }, { status: 500 });
    }
}

/**
 * POST /api/recipient-lists — Save a new recipient list.
 */
export async function POST(request: NextRequest) {
    try {
        const user = await getAuthenticatedUser(request);
        if (!user) {
            return NextResponse.json({ status: false, message: "Unauthorized", error: "Unauthorized" }, { status: 401 });
        }

        const body = await request.json();
        const parsed = createListSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ status: false, message: "Validation error", error: parsed.error.flatten() }, { status: 400 });
        }

        const list = await prisma.recipientList.create({
            data: {
                userId: user.id,
                name: parsed.data.name,
                contacts: parsed.data.contacts,
            },
        });

        return NextResponse.json({ status: true, message: "Recipient list saved", data: list }, { status: 201 });
    } catch (error) {
        console.error("Failed to save recipient list:", error);
        return NextResponse.json({ status: false, message: "Failed to save list", error: "Failed to save list" }, { status: 500 });
    }
}
