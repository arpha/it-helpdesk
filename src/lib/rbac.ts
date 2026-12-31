export interface RoleDefinition {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    default_unit_scope: "simrs" | "ipsrs" | null;
    is_system: boolean;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface PermissionDefinition {
    id: string;
    code: string;
    name: string;
    module: string;
    route_pattern: string | null;
    sort_order: number;
}

export const ROUTE_PERMISSION_MAP: Record<string, string> = {
    "/dashboard": "menu.dashboard",
    "/tickets": "tickets.view",
    "/tickets/reports": "tickets.reports.view",
    "/qr-generator": "tools.qr.view",
    "/tools/convert": "tools.convert.view",
    "/sop": "sop.view",
    "/knowledge-base": "kb.view",
    "/reports": "reports.view",
    "/reports/schedules": "reports.schedules.view",
    "/reports/calendar": "reports.calendar.view",
    "/atk/items": "atk.items.view",
    "/atk/requests": "atk.requests.view",
    "/atk/purchase": "atk.purchase.view",
    "/atk/reports": "atk.reports.view",
    "/atk/stock-opname": "atk.opname.view",
    "/assets": "assets.view",
    "/assets/categories": "assets.categories.view",
    "/assets/maintenance": "assets.maintenance.view",
    "/assets/borrowing": "assets.borrowing.view",
    "/assets/distribution": "assets.distribution.view",
    "/assets/reports": "assets.reports.view",
    "/master/users": "master.users.view",
    "/master/locations": "master.locations.view",
    "/master/fingerprints": "master.fingerprints.view",
    "/master/server-logbook": "master.server_logbook.view",
    "/master/ticket-categories": "master.ticket_categories.view",
    "/master/roles": "master.roles.manage",
};

const ALL_PERMISSION_CODES = [
    ...Object.values(ROUTE_PERMISSION_MAP),
    "tickets.create",
    "tickets.edit",
    "tickets.complete",
    "tickets.delete",
];

/**
 * Fallback permission set used when RBAC tables are not yet migrated or unreachable.
 */
export function getFallbackPermissionsForRole(role: string): string[] {
    if (role === "admin") {
        return ALL_PERMISSION_CODES;
    }
    if (role === "user") {
        return [
            "menu.dashboard",
            "tools.qr.view",
            "reports.view",
            "reports.schedules.view",
            "reports.calendar.view",
        ];
    }
    if (role === "staff_ipsrs" || role === "manager_ipsrs") {
        return ALL_PERMISSION_CODES.filter(
            (c) =>
                ![
                    "master.roles.manage",
                    "sop.view",
                    "kb.view",
                    "tools.convert.view",
                    "master.fingerprints.view",
                    "master.server_logbook.view",
                ].includes(c)
        );
    }
    return ALL_PERMISSION_CODES.filter((c) => c !== "master.roles.manage");
}
