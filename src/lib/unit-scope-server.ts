import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveEffectiveUnit, UNIT_SCOPE_COOKIE, UnitScope } from "./unit-scope";

/**
 * Resolves the active unit_scope securely on the server.
 * Unit-locked roles (staff_it/manager_it -> simrs, staff_ipsrs/manager_ipsrs -> ipsrs)
 * cannot override their unit via cookies.
 */
export async function getServerUnitScope(): Promise<{
    unitScope: UnitScope;
    role: string | null;
    userId: string | null;
}> {
    const cookieStore = await cookies();
    const cookieUnit = cookieStore.get(UNIT_SCOPE_COOKIE)?.value;

    const authClient = await createClient();
    const {
        data: { user },
    } = await authClient.auth.getUser();

    if (!user) {
        return {
            unitScope: resolveEffectiveUnit(null, cookieUnit),
            role: null,
            userId: null,
        };
    }

    const adminSupabase = createAdminClient();
    const { data: profile } = await adminSupabase
        .from("profiles")
        .select("role, unit_scope")
        .eq("id", user.id)
        .single();

    const role = profile?.role || null;
    const unitScope = resolveEffectiveUnit(role, cookieUnit || profile?.unit_scope);

    return {
        unitScope,
        role,
        userId: user.id,
    };
}
