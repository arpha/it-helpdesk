"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useUnitScope } from "@/hooks/use-unit-scope";
import { UnitScope } from "@/lib/unit-scope";

export type AssetRelationSummary = {
    id: string;
    asset_code: string;
    name: string;
    status?: string;
    connection_note?: string | null;
    parent_asset_id?: string | null;
    location_id?: string | null;
    assigned_to?: string | null;
    locations?: {
        name: string;
    } | null;
    asset_categories?: {
        name: string;
    } | null;
};

export type Asset = {
    id: string;
    asset_code: string;
    category_id: string | null;
    name: string;
    serial_number: string | null;
    purchase_date: string | null;
    warranty_expiry: string | null;
    useful_life_years: number;
    status: "active" | "maintenance" | "damage" | "disposed";
    ownership_status: "purchase" | "rent";
    location: string | null;
    location_id: string | null;
    assigned_to: string | null;
    parent_asset_id: string | null;
    connection_note: string | null;
    image_url: string | null;
    qr_code_url: string | null;
    notes: string | null;
    specifications: Record<string, string> | null;
    is_borrowable: boolean;
    barcode_status: "not_printed" | "printed" | "installed";
    created_by: string | null;
    created_at: string;
    updated_at: string;
    asset_categories: {
        name: string;
    } | null;
    locations: {
        name: string;
    } | null;
    profiles: {
        id: string;
        full_name: string | null;
        username: string | null;
    } | null;
    parent_asset?: AssetRelationSummary | null;
    peripherals?: AssetRelationSummary[];
};

type UseAssetsParams = {
    page: number;
    limit: number;
    search?: string;
    status?: string;
    categoryId?: string;
    barcodeStatus?: string;
    relationFilter?: "all" | "parents" | "peripherals";
    excludeStatuses?: string[];
    unitScope?: UnitScope;
};

type AssetsResult = {
    data: Asset[];
    totalItems: number;
    totalPages: number;
};

async function fetchAssets(params: UseAssetsParams): Promise<AssetsResult> {
    const supabase = createClient();
    const { page, limit, search, status, categoryId, barcodeStatus, relationFilter, excludeStatuses, unitScope = "simrs" } = params;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    // Use standard select without inner join enforcement for global search
    // to ensure assets without locations can still be found by name/code
    let query = supabase
        .from("assets")
        .select(
            `
            *,
            asset_categories(name),
            locations(name),
            profiles:assigned_to(id, full_name, username)
        `,
            { count: "exact" }
        )
        .eq("unit_scope", unitScope);

    if (search) {
        // Split by space to allow multi-term search (e.g. "Laptop Gizi")
        const terms = search.trim().split(/\s+/);

        for (const term of terms) {
            // 1. Find locations matching the term
            const { data: locations } = await supabase
                .from("locations")
                .select("id")
                .ilike("name", `%${term}%`);

            const locIds = locations?.map(l => l.id) || [];

            // 2. Build OR query: Name match OR (if locs found) Location ID match
            let orQuery = `name.ilike.%${term}%,asset_code.ilike.%${term}%,serial_number.ilike.%${term}%`;

            if (locIds.length > 0) {
                orQuery += `,location_id.in.(${locIds.join(",")})`;
            }

            query = query.or(orQuery);
        }
    }

    if (status && status !== "all") {
        query = query.eq("status", status);
    }

    if (excludeStatuses && excludeStatuses.length > 0) {
        query = query.not("status", "in", `(${excludeStatuses.join(",")})`);
    }

    if (categoryId && categoryId !== "all") {
        query = query.eq("category_id", categoryId);
    }

    if (barcodeStatus && barcodeStatus !== "all") {
        query = query.eq("barcode_status", barcodeStatus);
    }

    if (relationFilter === "parents") {
        query = query.is("parent_asset_id", null);
    } else if (relationFilter === "peripherals") {
        query = query.not("parent_asset_id", "is", null);
    }

    const { data, count, error } = await query
        .order("created_at", { ascending: false })
        .range(from, to);

    if (error) {
        throw new Error(error.message);
    }

    const rows = (data as unknown as Asset[]) || [];

    if (rows.length > 0) {
        const assetIds = rows.map((r) => r.id);
        const parentIds = Array.from(
            new Set(rows.map((r) => r.parent_asset_id).filter((id): id is string => Boolean(id)))
        );

        const [parentsRes, peripheralsRes] = await Promise.all([
            parentIds.length > 0
                ? supabase
                    .from("assets")
                    .select("id, asset_code, name, status, location_id, assigned_to, locations(name), asset_categories(name)")
                    .in("id", parentIds)
                : Promise.resolve({ data: [], error: null }),
            supabase
                .from("assets")
                .select("id, asset_code, name, status, connection_note, parent_asset_id, locations(name), asset_categories(name)")
                .in("parent_asset_id", assetIds)
                .order("name", { ascending: true }),
        ]);

        const parentMap = new Map<string, AssetRelationSummary>();
        if (!parentsRes.error && parentsRes.data) {
            for (const p of parentsRes.data as unknown as AssetRelationSummary[]) {
                parentMap.set(p.id, p);
            }
        }

        const peripheralsMap = new Map<string, AssetRelationSummary[]>();
        if (!peripheralsRes.error && peripheralsRes.data) {
            for (const child of peripheralsRes.data as unknown as AssetRelationSummary[]) {
                if (!child.parent_asset_id) continue;
                const list = peripheralsMap.get(child.parent_asset_id) || [];
                list.push(child);
                peripheralsMap.set(child.parent_asset_id, list);
            }
        }

        for (const row of rows) {
            row.parent_asset = row.parent_asset_id ? parentMap.get(row.parent_asset_id) || null : null;
            row.peripherals = peripheralsMap.get(row.id) || [];
        }
    }

    return {
        data: rows,
        totalItems: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
    };
}

export function useAssets(params: UseAssetsParams) {
    const { unitScope: activeUnit } = useUnitScope();
    const unitScope = params.unitScope || activeUnit;
    return useQuery({
        queryKey: ["assets", unitScope, params.page, params.limit, params.search, params.status, params.categoryId, params.barcodeStatus, params.relationFilter, params.excludeStatuses],
        queryFn: () => fetchAssets({ ...params, unitScope }),
    });
}

export function useAllAssetsSummary() {
    const { unitScope } = useUnitScope();
    return useQuery({
        queryKey: ["assets-summary", unitScope],
        queryFn: async () => {
            const supabase = createClient();
            const { data, error } = await supabase
                .from("assets")
                .select("id, asset_code, name, status, parent_asset_id, location_id, assigned_to, locations(name), asset_categories(name)")
                .eq("unit_scope", unitScope)
                .not("status", "in", "(damage,disposed)")
                .order("name", { ascending: true });

            if (error) {
                throw new Error(error.message);
            }
            return (data as unknown as AssetRelationSummary[]) || [];
        },
    });
}
