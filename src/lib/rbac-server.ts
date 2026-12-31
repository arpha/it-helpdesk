import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getFallbackPermissionsForRole, ROUTE_PERMISSION_MAP } from "./rbac";

export async function getPermissionsForRoleServer(role: string | null | undefined): Promise<Set<string>> {
    const resolvedRole = role || "user";
    if (resolvedRole === "admin") {
        return new Set(getFallbackPermissionsForRole("admin"));
    }

    try {
        const supabase = createAdminClient();
        const { data, error } = await supabase
            .from("role_permissions")
            .select("permission_code")
            .eq("role_slug", resolvedRole)
            .eq("is_allowed", true);

        if (error || !data || data.length === 0) {
            return new Set(getFallbackPermissionsForRole(resolvedRole));
        }

        return new Set(data.map((r) => r.permission_code));
    } catch {
        return new Set(getFallbackPermissionsForRole(resolvedRole));
    }
}

export async function getCurrentUserRoleAndPermissions(): Promise<{
    userId: string | null;
    role: string;
    permissions: Set<string>;
}> {
    try {
        const authClient = await createClient();
        const {
            data: { user },
        } = await authClient.auth.getUser();

        if (!user) {
            return { userId: null, role: "user", permissions: new Set() };
        }

        const adminSupabase = createAdminClient();
        const { data: profile } = await adminSupabase
            .from("profiles")
            .select("role")
            .eq("id", user.id)
            .single();

        const role = profile?.role || "user";
        const permissions = await getPermissionsForRoleServer(role);
        return { userId: user.id, role, permissions };
    } catch {
        return { userId: null, role: "user", permissions: new Set() };
    }
}

export async function requirePermission(permissionCode: string): Promise<{
    allowed: boolean;
    userId: string | null;
    role: string;
}> {
    const { userId, role, permissions } = await getCurrentUserRoleAndPermissions();
    if (!userId) {
        return { allowed: false, userId: null, role: "user" };
    }
    if (role === "admin") {
        return { allowed: true, userId, role };
    }
    return { allowed: permissions.has(permissionCode), userId, role };
}

export function getRequiredPermissionForPath(pathname: string): string | null {
    // Exact match first, then longest prefix match
    if (ROUTE_PERMISSION_MAP[pathname]) {
        return ROUTE_PERMISSION_MAP[pathname];
    }
    const entries = Object.entries(ROUTE_PERMISSION_MAP).sort(
        (a, b) => b[0].length - a[0].length
    );
    for (const [route, perm] of entries) {
        if (pathname === route || pathname.startsWith(`${route}/`)) {
            return perm;
        }
    }
    return null;
}
