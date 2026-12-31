"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserRoleAndPermissions } from "@/lib/rbac-server";
import type { PermissionDefinition, RoleDefinition } from "@/lib/rbac";
import { revalidatePath } from "next/cache";

export interface RolesMatrixData {
    roles: RoleDefinition[];
    permissions: PermissionDefinition[];
    rolePermissions: Record<string, string[]>;
}

type ActionResult<T = unknown> = {
    success: boolean;
    error?: string;
    data?: T;
};

function sanitizeRoleSlug(raw: string): string {
    return raw
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 36);
}

async function assertAdmin(): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
    const { userId, role } = await getCurrentUserRoleAndPermissions();
    if (!userId || role !== "admin") {
        return { ok: false, error: "Hanya Admin yang dapat mengelola role & hak akses" };
    }
    return { ok: true, userId };
}

export async function getRolesMatrixData(): Promise<ActionResult<RolesMatrixData>> {
    const auth = await assertAdmin();
    if (!auth.ok) return { success: false, error: auth.error };

    try {
        const supabase = createAdminClient();
        const [{ data: roles, error: rErr }, { data: permissions, error: pErr }, { data: mappings, error: mErr }] =
            await Promise.all([
                supabase
                    .from("roles")
                    .select("*")
                    .order("is_system", { ascending: false })
                    .order("name", { ascending: true }),
                supabase
                    .from("permissions")
                    .select("*")
                    .order("sort_order", { ascending: true }),
                supabase
                    .from("role_permissions")
                    .select("role_slug, permission_code, is_allowed")
                    .eq("is_allowed", true),
            ]);

        if (rErr) return { success: false, error: rErr.message };
        if (pErr) return { success: false, error: pErr.message };
        if (mErr) return { success: false, error: mErr.message };

        const rolePermissions: Record<string, string[]> = {};
        for (const r of roles || []) {
            rolePermissions[r.slug] = [];
        }
        for (const m of mappings || []) {
            if (!rolePermissions[m.role_slug]) rolePermissions[m.role_slug] = [];
            rolePermissions[m.role_slug].push(m.permission_code);
        }

        return {
            success: true,
            data: {
                roles: (roles || []) as RoleDefinition[],
                permissions: (permissions || []) as PermissionDefinition[],
                rolePermissions,
            },
        };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Gagal memuat data role",
        };
    }
}

export async function createCustomRole(input: {
    name: string;
    slug?: string;
    description?: string;
    default_unit_scope?: "simrs" | "ipsrs" | null;
    template_role_slug?: string;
}): Promise<ActionResult<RoleDefinition>> {
    const auth = await assertAdmin();
    if (!auth.ok) return { success: false, error: auth.error };

    const name = input.name.trim();
    const slug = sanitizeRoleSlug(input.slug || name);
    if (!name || !slug || slug.length < 2) {
        return { success: false, error: "Nama dan kode slug role minimal 2 karakter (huruf/angka)" };
    }

    try {
        const supabase = createAdminClient();

        // Check duplicate slug
        const { data: existing } = await supabase
            .from("roles")
            .select("id")
            .eq("slug", slug)
            .maybeSingle();

        if (existing) {
            return { success: false, error: `Role dengan kode '${slug}' sudah ada` };
        }

        // Register value in PostgreSQL user_role enum safely
        const { error: enumErr } = await supabase.rpc("ensure_user_role_value", {
            role_slug: slug,
        });
        if (enumErr) {
            return { success: false, error: `Gagal mendaftarkan enum role: ${enumErr.message}` };
        }

        const { data: created, error: insErr } = await supabase
            .from("roles")
            .insert({
                slug,
                name,
                description: input.description?.trim() || null,
                default_unit_scope: input.default_unit_scope || null,
                is_system: false,
                is_active: true,
            })
            .select("*")
            .single();

        if (insErr || !created) {
            return { success: false, error: insErr?.message || "Gagal membuat role baru" };
        }

        // Copy permissions from template role or default to menu.dashboard
        let allowedCodes = ["menu.dashboard"];
        if (input.template_role_slug) {
            const { data: tmplPerms } = await supabase
                .from("role_permissions")
                .select("permission_code")
                .eq("role_slug", input.template_role_slug)
                .eq("is_allowed", true);
            if (tmplPerms && tmplPerms.length > 0) {
                allowedCodes = tmplPerms.map((p) => p.permission_code);
            }
        }

        const { data: allPerms } = await supabase.from("permissions").select("code");
        if (allPerms && allPerms.length > 0) {
            const allowedSet = new Set(allowedCodes);
            await supabase.from("role_permissions").insert(
                allPerms.map((p) => ({
                    role_slug: slug,
                    permission_code: p.code,
                    is_allowed: allowedSet.has(p.code),
                    updated_by: auth.userId,
                }))
            );
        }

        revalidatePath("/master/roles");
        revalidatePath("/master/users");
        return { success: true, data: created as RoleDefinition };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Gagal membuat role",
        };
    }
}

export async function updateRoleDetails(input: {
    id: string;
    name: string;
    description?: string;
    default_unit_scope?: "simrs" | "ipsrs" | null;
}): Promise<ActionResult> {
    const auth = await assertAdmin();
    if (!auth.ok) return { success: false, error: auth.error };

    try {
        const supabase = createAdminClient();
        const { error } = await supabase
            .from("roles")
            .update({
                name: input.name.trim(),
                description: input.description?.trim() || null,
                default_unit_scope: input.default_unit_scope || null,
                updated_at: new Date().toISOString(),
            })
            .eq("id", input.id);

        if (error) return { success: false, error: error.message };

        revalidatePath("/master/roles");
        revalidatePath("/master/users");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Gagal memperbarui role",
        };
    }
}

export async function deleteCustomRole(roleId: string): Promise<ActionResult> {
    const auth = await assertAdmin();
    if (!auth.ok) return { success: false, error: auth.error };

    try {
        const supabase = createAdminClient();
        const { data: targetRole } = await supabase
            .from("roles")
            .select("slug, is_system")
            .eq("id", roleId)
            .single();

        if (!targetRole) return { success: false, error: "Role tidak ditemukan" };
        if (targetRole.is_system) {
            return { success: false, error: "Role bawaan sistem tidak dapat dihapus" };
        }

        const { count } = await supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("role", targetRole.slug);

        if ((count || 0) > 0) {
            return {
                success: false,
                error: `Role masih digunakan oleh ${count} pengguna. Ubah role pengguna tersebut terlebih dahulu.`,
            };
        }

        const { error } = await supabase.from("roles").delete().eq("id", roleId);
        if (error) return { success: false, error: error.message };

        revalidatePath("/master/roles");
        revalidatePath("/master/users");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Gagal menghapus role",
        };
    }
}

export async function saveRolePermissions(input: {
    roleSlug: string;
    allowedPermissionCodes: string[];
}): Promise<ActionResult> {
    const auth = await assertAdmin();
    if (!auth.ok) return { success: false, error: auth.error };

    if (input.roleSlug === "admin") {
        return { success: false, error: "Hak akses Administrator selalu penuh dan tidak dapat dikurangi" };
    }

    try {
        const supabase = createAdminClient();
        const { data: allPerms, error: pErr } = await supabase.from("permissions").select("code");
        if (pErr || !allPerms) {
            return { success: false, error: pErr?.message || "Gagal memuat katalog izin" };
        }

        const allowedSet = new Set(input.allowedPermissionCodes);
        const nowIso = new Date().toISOString();

        const rows = allPerms.map((p) => ({
            role_slug: input.roleSlug,
            permission_code: p.code,
            is_allowed: allowedSet.has(p.code),
            updated_by: auth.userId,
            updated_at: nowIso,
        }));

        const { error: upsertErr } = await supabase
            .from("role_permissions")
            .upsert(rows, { onConflict: "role_slug,permission_code" });

        if (upsertErr) return { success: false, error: upsertErr.message };

        revalidatePath("/", "layout");
        revalidatePath("/master/roles");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Gagal menyimpan hak akses",
        };
    }
}
