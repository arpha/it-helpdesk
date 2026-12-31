"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useUnitScope } from "@/hooks/use-unit-scope";
import { UnitScope } from "@/lib/unit-scope";

export type TicketCategory = {
    id: string;
    unit_scope: UnitScope;
    slug: string;
    name: string;
    color: string;
    is_active: boolean;
    sort_order: number;
};

export function useTicketCategories(options?: {
    unitScope?: UnitScope;
    includeInactive?: boolean;
}) {
    const { unitScope: activeUnit } = useUnitScope();
    const targetUnit = options?.unitScope || activeUnit;
    const includeInactive = options?.includeInactive ?? false;

    return useQuery({
        queryKey: ["ticket-categories", targetUnit, includeInactive],
        queryFn: async () => {
            const supabase = createClient();
            let query = supabase
                .from("ticket_categories")
                .select("*")
                .eq("unit_scope", targetUnit)
                .order("sort_order", { ascending: true })
                .order("name", { ascending: true });

            if (!includeInactive) {
                query = query.eq("is_active", true);
            }

            const { data, error } = await query;
            if (error) {
                throw new Error(error.message);
            }

            return (data as TicketCategory[]) || [];
        },
    });
}
