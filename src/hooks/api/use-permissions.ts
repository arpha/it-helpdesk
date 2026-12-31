"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useAuthStore } from "@/stores/auth-store";
import {
    getFallbackPermissionsForRole,
    ROUTE_PERMISSION_MAP,
    type RoleDefinition,
} from "@/lib/rbac";

export function useRoles() {
    return useQuery({
        queryKey: ["rbac-roles"],
        queryFn: async (): Promise<RoleDefinition[]> => {
            const supabase = createClient();
            const { data, error } = await supabase
                .from("roles")
                .select("*")
                .eq("is_active", true)
                .order("is_system", { ascending: false })
                .order("name", { ascending: true });

            if (error || !data || data.length === 0) {
                return [
                    { id: "admin", slug: "admin", name: "Administrator", description: null, default_unit_scope: null, is_system: true, is_active: true },
                    { id: "user", slug: "user", name: "Pengguna / Unit", description: null, default_unit_scope: null, is_system: true, is_active: true },
                    { id: "staff_it", slug: "staff_it", name: "Staff IT (SIMRS)", description: null, default_unit_scope: "simrs", is_system: true, is_active: true },
                    { id: "manager_it", slug: "manager_it", name: "Manager IT (SIMRS)", description: null, default_unit_scope: "simrs", is_system: true, is_active: true },
                    { id: "staff_ipsrs", slug: "staff_ipsrs", name: "Staff IPSRS", description: null, default_unit_scope: "ipsrs", is_system: true, is_active: true },
                    { id: "manager_ipsrs", slug: "manager_ipsrs", name: "Manager IPSRS", description: null, default_unit_scope: "ipsrs", is_system: true, is_active: true },
                ];
            }
            return data as RoleDefinition[];
        },
        staleTime: 60_000,
    });
}

export function usePermissions() {
    const user = useAuthStore((s) => s.user);
    const role = user?.role || "user";

    const query = useQuery({
        queryKey: ["rbac-permissions", role],
        queryFn: async (): Promise<string[]> => {
            if (role === "admin") {
                return getFallbackPermissionsForRole("admin");
            }
            const supabase = createClient();
            const { data, error } = await supabase
                .from("role_permissions")
                .select("permission_code")
                .eq("role_slug", role)
                .eq("is_allowed", true);

            if (error || !data || data.length === 0) {
                return getFallbackPermissionsForRole(role);
            }
            return data.map((r) => r.permission_code);
        },
        staleTime: 60_000,
    });

    const permissionSet = new Set(query.data || getFallbackPermissionsForRole(role));

    const can = (permissionCode: string): boolean => {
        if (role === "admin") return true;
        return permissionSet.has(permissionCode);
    };

    const canAccessRoute = (href: string): boolean => {
        if (role === "admin") return true;
        const required = ROUTE_PERMISSION_MAP[href];
        if (!required) return true;
        return permissionSet.has(required);
    };

    return {
        role,
        permissions: permissionSet,
        isLoading: query.isLoading,
        can,
        canAccessRoute,
    };
}
