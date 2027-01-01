"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import {
    canRoleSwitchUnit,
    getLockedUnitForRole,
    normalizeUnitScope,
    resolveEffectiveUnit,
    UNIT_SCOPE_COOKIE,
    UnitScope,
} from "@/lib/unit-scope";

function readUnitCookie(): UnitScope {
    if (typeof document === "undefined") return "simrs";
    const match = document.cookie
        .split("; ")
        .find((row) => row.startsWith(`${UNIT_SCOPE_COOKIE}=`));
    return normalizeUnitScope(match?.split("=")[1]);
}

function writeUnitCookie(unit: UnitScope) {
    if (typeof document === "undefined") return;
    document.cookie = `${UNIT_SCOPE_COOKIE}=${unit}; path=/; max-age=31536000; SameSite=Lax`;
}

export function useUnitScope() {
    const router = useRouter();
    const queryClient = useQueryClient();
    const user = useAuthStore((s) => s.user);
    const [cookieUnit, setCookieUnit] = useState<UnitScope>("simrs");

    useEffect(() => {
        setCookieUnit(readUnitCookie());
    }, []);

    const lockedUnit = getLockedUnitForRole(user?.role);
    const unitScope: UnitScope = resolveEffectiveUnit(
        user?.role,
        cookieUnit || user?.unit_scope
    );
    const canSwitch = canRoleSwitchUnit(user?.role);

    useEffect(() => {
        if (lockedUnit && readUnitCookie() !== lockedUnit) {
            writeUnitCookie(lockedUnit);
            setCookieUnit(lockedUnit);
        }
    }, [lockedUnit]);

    const setUnitScope = useCallback(
        (nextUnit: UnitScope) => {
            if (!canSwitch && lockedUnit && nextUnit !== lockedUnit) {
                return;
            }
            if (nextUnit === unitScope) {
                return;
            }
            writeUnitCookie(nextUnit);
            setCookieUnit(nextUnit);
            queryClient.clear();
            if (typeof window !== "undefined") {
                window.location.reload();
                return;
            }
            router.refresh();
        },
        [canSwitch, lockedUnit, unitScope, queryClient, router]
    );

    return {
        unitScope,
        setUnitScope,
        canSwitch,
        isLocked: Boolean(lockedUnit),
    };
}
