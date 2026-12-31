"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { usePermissions } from "@/hooks/api/use-permissions";
import { ROUTE_PERMISSION_MAP } from "@/lib/rbac";

function findRequiredPermission(pathname: string): string | null {
    if (ROUTE_PERMISSION_MAP[pathname]) return ROUTE_PERMISSION_MAP[pathname];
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

export function RoutePermissionGuard() {
    const pathname = usePathname();
    const router = useRouter();
    const { role, can, isLoading } = usePermissions();

    useEffect(() => {
        if (isLoading || role === "admin" || !pathname || pathname === "/dashboard") return;
        const requiredPerm = findRequiredPermission(pathname);
        if (requiredPerm && !can(requiredPerm)) {
            router.replace("/dashboard");
        }
    }, [pathname, role, can, isLoading, router]);

    return null;
}
