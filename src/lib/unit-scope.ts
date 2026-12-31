export type UnitScope = "simrs" | "ipsrs";

export const UNIT_SCOPE_COOKIE = "simantap_unit_scope";

export const UNIT_META: Record<
    UnitScope,
    {
        code: UnitScope;
        label: string;
        shortLabel: string;
        description: string;
        whatsappTag: string;
        assetPrefix: string;
    }
> = {
    simrs: {
        code: "simrs",
        label: "SIMRS (IT & Sistem Informasi)",
        shortLabel: "SIMRS / IT",
        description: "Komputer, Printer, Jaringan, Aplikasi SIMRS, Server & Finger",
        whatsappTag: "#halokangit",
        assetPrefix: "AST",
    },
    ipsrs: {
        code: "ipsrs",
        label: "IPSRS (Sarana & Prasarana RS)",
        shortLabel: "IPSRS",
        description: "Kelistrikan, AC/HVAC, Plumbing/Air, Bangunan, Gas Medis & Utilitas",
        whatsappTag: "#puntenIPSRS",
        assetPrefix: "IPSRS",
    },
};

export function normalizeUnitScope(value: string | null | undefined): UnitScope {
    return value === "ipsrs" ? "ipsrs" : "simrs";
}

/**
 * Returns locked unit for unit-bound staff/manager roles, or null if the role can switch units.
 */
export function getLockedUnitForRole(role: string | null | undefined): UnitScope | null {
    if (role === "staff_it" || role === "manager_it") return "simrs";
    if (role === "staff_ipsrs" || role === "manager_ipsrs") return "ipsrs";
    return null;
}

export function canRoleSwitchUnit(role: string | null | undefined): boolean {
    return role === "admin" || role === "user";
}

export function resolveEffectiveUnit(
    role: string | null | undefined,
    requestedUnit: string | null | undefined
): UnitScope {
    const locked = getLockedUnitForRole(role);
    if (locked) return locked;
    return normalizeUnitScope(requestedUnit);
}

export function getTechnicianRolesForUnit(unit: UnitScope): string[] {
    return unit === "ipsrs" ? ["staff_ipsrs", "manager_ipsrs"] : ["staff_it", "admin"];
}

export function getManagerRolesForUnit(unit: UnitScope): string[] {
    return unit === "ipsrs" ? ["manager_ipsrs", "admin"] : ["manager_it", "admin"];
}
