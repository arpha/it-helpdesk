"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { revalidatePath } from "next/cache";

export type TicketCategoryInput = {
    name: string;
    slug?: string;
    color?: string;
    sort_order?: number;
    is_active?: boolean;
};

function toSlug(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

export async function createTicketCategory(input: TicketCategoryInput) {
    try {
        const { unitScope, role } = await getServerUnitScope();
        if (!role || !["admin", "manager_it", "manager_ipsrs"].includes(role)) {
            return { success: false, error: "Anda tidak memiliki izin mengelola kategori tiket." };
        }

        const name = input.name.trim();
        const slug = toSlug(input.slug || name);
        if (!name || !slug) {
            return { success: false, error: "Nama kategori wajib diisi." };
        }

        const supabase = createAdminClient();
        const { error } = await supabase.from("ticket_categories").insert({
            unit_scope: unitScope,
            slug,
            name,
            color: input.color || "blue",
            sort_order: input.sort_order ?? 0,
            is_active: input.is_active ?? true,
        });

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/master/ticket-categories");
        revalidatePath("/tickets");
        return { success: true };
    } catch (err) {
        return {
            success: false,
            error: err instanceof Error ? err.message : "Unknown error",
        };
    }
}

export async function updateTicketCategory(
    id: string,
    input: TicketCategoryInput
) {
    try {
        const { unitScope, role } = await getServerUnitScope();
        if (!role || !["admin", "manager_it", "manager_ipsrs"].includes(role)) {
            return { success: false, error: "Anda tidak memiliki izin mengelola kategori tiket." };
        }

        const supabase = createAdminClient();
        const { error } = await supabase
            .from("ticket_categories")
            .update({
                name: input.name.trim(),
                color: input.color || "blue",
                sort_order: input.sort_order ?? 0,
                is_active: input.is_active ?? true,
                updated_at: new Date().toISOString(),
            })
            .eq("id", id)
            .eq("unit_scope", unitScope);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/master/ticket-categories");
        revalidatePath("/tickets");
        return { success: true };
    } catch (err) {
        return {
            success: false,
            error: err instanceof Error ? err.message : "Unknown error",
        };
    }
}

export async function deleteTicketCategory(id: string) {
    try {
        const { unitScope, role } = await getServerUnitScope();
        if (!role || !["admin", "manager_it", "manager_ipsrs"].includes(role)) {
            return { success: false, error: "Anda tidak memiliki izin menghapus kategori tiket." };
        }

        const supabase = createAdminClient();
        const { error } = await supabase
            .from("ticket_categories")
            .delete()
            .eq("id", id)
            .eq("unit_scope", unitScope);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/master/ticket-categories");
        revalidatePath("/tickets");
        return { success: true };
    } catch (err) {
        return {
            success: false,
            error: err instanceof Error ? err.message : "Unknown error",
        };
    }
}
