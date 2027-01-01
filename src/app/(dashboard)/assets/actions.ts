"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { revalidatePath } from "next/cache";

type CreateAssetInput = {
    asset_code: string;
    category_id?: string;
    name: string;
    serial_number?: string;
    purchase_date?: string;
    warranty_expiry?: string;
    useful_life_years?: number;
    status?: string;
    ownership_status?: string;
    vendor_id?: string | null;
    lease_start_date?: string | null;
    lease_end_date?: string | null;
    monthly_lease_cost?: number | null;
    location_id?: string;
    assigned_to?: string;
    parent_asset_id?: string | null;
    connection_note?: string | null;
    image_url?: string;
    notes?: string;
    specifications?: Record<string, string>;
    is_borrowable?: boolean;
    barcode_status?: string;
};

type UpdateAssetInput = CreateAssetInput & {
    id: string;
    sync_peripherals_location?: boolean;
};

async function validateParentAsset(
    supabase: ReturnType<typeof createAdminClient>,
    assetId: string,
    parentAssetId: string
): Promise<string | null> {
    if (assetId === parentAssetId) {
        return "Aset tidak dapat terhubung ke dirinya sendiri.";
    }

    let currentId: string | null = parentAssetId;
    const visited = new Set<string>([assetId]);

    for (let depth = 0; depth < 10 && currentId; depth++) {
        if (visited.has(currentId)) {
            return "Relasi melingkar tidak diperbolehkan (aset induk tidak boleh menjadi bawahan dari peripheral ini).";
        }
        visited.add(currentId);

        const { data }: { data: { parent_asset_id: string | null } | null } = await supabase
            .from("assets")
            .select("parent_asset_id")
            .eq("id", currentId)
            .single();

        currentId = data?.parent_asset_id || null;
    }

    return null;
}

type ActionResult = {
    success: boolean;
    error?: string;
    id?: string;
    url?: string;
};

export async function createAsset(input: CreateAssetInput): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Not authenticated" };
        }

        const { unitScope } = await getServerUnitScope();

        const { data, error } = await supabase
            .from("assets")
            .insert({
                asset_code: input.asset_code,
                category_id: input.category_id || null,
                name: input.name,
                serial_number: input.serial_number || null,
                purchase_date: input.purchase_date || null,
                warranty_expiry: input.warranty_expiry || null,
                useful_life_years: input.useful_life_years || 5,
                status: input.status || "active",
                ownership_status: input.ownership_status || "purchase",
                vendor_id: input.vendor_id || null,
                lease_start_date: input.lease_start_date || null,
                lease_end_date: input.lease_end_date || null,
                monthly_lease_cost: input.monthly_lease_cost ?? 0,
                location_id: input.location_id || null,
                assigned_to: input.assigned_to || null,
                parent_asset_id: input.parent_asset_id || null,
                connection_note: input.connection_note || null,
                image_url: input.image_url || null,
                notes: input.notes || null,
                specifications: input.specifications || {},
                is_borrowable: input.is_borrowable || false,
                barcode_status: input.barcode_status || "not_printed",
                unit_scope: unitScope,
                created_by: user.id,
            })
            .select("id")
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/assets");
        return { success: true, id: data.id };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function updateAsset(input: UpdateAssetInput): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        if (input.parent_asset_id) {
            const validationError = await validateParentAsset(
                supabase,
                input.id,
                input.parent_asset_id
            );
            if (validationError) {
                return { success: false, error: validationError };
            }
        }

        const { error } = await supabase
            .from("assets")
            .update({
                asset_code: input.asset_code,
                category_id: input.category_id || null,
                name: input.name,
                serial_number: input.serial_number || null,
                purchase_date: input.purchase_date || null,
                warranty_expiry: input.warranty_expiry || null,
                useful_life_years: input.useful_life_years || 5,
                status: input.status || "active",
                ownership_status: input.ownership_status || "purchase",
                vendor_id: input.vendor_id || null,
                lease_start_date: input.lease_start_date || null,
                lease_end_date: input.lease_end_date || null,
                monthly_lease_cost: input.monthly_lease_cost ?? 0,
                location_id: input.location_id || null,
                assigned_to: input.assigned_to || null,
                parent_asset_id: input.parent_asset_id || null,
                connection_note: input.connection_note || null,
                image_url: input.image_url || null,
                notes: input.notes || null,
                specifications: input.specifications || {},
                is_borrowable: input.is_borrowable || false,
                barcode_status: input.barcode_status || undefined,
            })
            .eq("id", input.id);

        if (error) {
            return { success: false, error: error.message };
        }

        if (input.sync_peripherals_location) {
            await supabase
                .from("assets")
                .update({ location_id: input.location_id || null })
                .eq("parent_asset_id", input.id);
        }

        revalidatePath("/assets");
        revalidatePath(`/public/assets/${input.id}`);
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function setAssetParent(
    assetId: string,
    parentAssetId: string | null,
    connectionNote?: string | null,
    syncLocationWithParent: boolean = false
): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Not authenticated" };
        }

        if (parentAssetId) {
            const validationError = await validateParentAsset(supabase, assetId, parentAssetId);
            if (validationError) {
                return { success: false, error: validationError };
            }
        }

        const updatePayload: Record<string, string | null> = {
            parent_asset_id: parentAssetId || null,
            connection_note: parentAssetId ? (connectionNote || null) : null,
        };

        if (parentAssetId && syncLocationWithParent) {
            const { data: parentAsset } = await supabase
                .from("assets")
                .select("location_id")
                .eq("id", parentAssetId)
                .single();

            if (parentAsset?.location_id) {
                updatePayload.location_id = parentAsset.location_id;
            }
        }

        const { error } = await supabase
            .from("assets")
            .update(updatePayload)
            .eq("id", assetId);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/assets");
        revalidatePath(`/public/assets/${assetId}`);
        if (parentAssetId) {
            revalidatePath(`/public/assets/${parentAssetId}`);
        }
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function deleteAsset(id: string): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        const { error } = await supabase
            .from("assets")
            .delete()
            .eq("id", id);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/assets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function updateBarcodeStatus(
    id: string,
    status: "not_printed" | "printed" | "installed"
): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        const { error } = await supabase
            .from("assets")
            .update({ barcode_status: status })
            .eq("id", id);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/assets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function uploadAssetImage(formData: FormData): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();
        const file = formData.get("file") as File;
        const assetId = formData.get("assetId") as string;

        if (!file) {
            return { success: false, error: "No file provided" };
        }

        const fileExt = file.name.split(".").pop();
        const fileName = `asset_${assetId}_${Date.now()}.${fileExt}`;
        const filePath = `assets/${fileName}`;

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const { error: uploadError } = await supabase.storage
            .from("images")
            .upload(filePath, buffer, {
                contentType: file.type,
                upsert: true,
            });

        if (uploadError) {
            return { success: false, error: uploadError.message };
        }

        const { data: urlData } = supabase.storage.from("images").getPublicUrl(filePath);

        return { success: true, url: urlData.publicUrl };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

// Generate next asset code
export async function generateAssetCode(categoryPrefix: string): Promise<string> {
    const supabase = createAdminClient();
    const { unitScope } = await getServerUnitScope();
    const resolvedPrefix = unitScope === "ipsrs" && categoryPrefix === "AST" ? "IPSRS" : categoryPrefix;
    const year = new Date().getFullYear();
    const prefix = `${resolvedPrefix}-${year}`;

    const { data } = await supabase
        .from("assets")
        .select("asset_code")
        .ilike("asset_code", `${prefix}%`)
        .order("asset_code", { ascending: false })
        .limit(1);

    if (data && data.length > 0) {
        const lastCode = data[0].asset_code;
        const lastNum = parseInt(lastCode.split("-").pop() || "0");
        return `${prefix}-${String(lastNum + 1).padStart(4, "0")}`;
    }

    return `${prefix}-0001`;
}

// Assign asset to user and record in history
export async function assignAssetToUser(
    assetId: string,
    userId: string | null,
    notes?: string
): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Not authenticated" };
        }

        // Close previous assignment if exists
        await supabase
            .from("asset_assignments")
            .update({ returned_at: new Date().toISOString() })
            .eq("asset_id", assetId)
            .is("returned_at", null);

        // Create new assignment if userId provided
        if (userId) {
            const { error: assignError } = await supabase
                .from("asset_assignments")
                .insert({
                    asset_id: assetId,
                    user_id: userId,
                    notes: notes || null,
                    assigned_by: user.id,
                });

            if (assignError) {
                return { success: false, error: assignError.message };
            }
        }

        // Update asset's assigned_to field
        const { error } = await supabase
            .from("assets")
            .update({ assigned_to: userId })
            .eq("id", assetId);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/assets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

// Get asset assignment history
export type AssetAssignment = {
    id: string;
    asset_id: string;
    user_id: string | null;
    assigned_at: string;
    returned_at: string | null;
    notes: string | null;
    assigned_by: string | null;
    user?: {
        id: string;
        full_name: string | null;
        username: string | null;
    } | null;
    assigner?: {
        id: string;
        full_name: string | null;
    } | null;
};

export async function getAssetAssignmentHistory(assetId: string): Promise<AssetAssignment[]> {
    const supabase = createAdminClient();

    const { data, error } = await supabase
        .from("asset_assignments")
        .select(`
            *,
            user:profiles!asset_assignments_user_id_fkey(id, full_name, username),
            assigner:profiles!asset_assignments_assigned_by_fkey(id, full_name)
        `)
        .eq("asset_id", assetId)
        .order("assigned_at", { ascending: false });

    if (error) {
        console.error("Error fetching assignment history:", error);
        return [];
    }

    return data || [];
}

export async function getAssetsByIds(ids: string[]): Promise<any[]> {
    const supabase = createAdminClient();

    const { data, error } = await supabase
        .from("assets")
        .select(`
            id,
            asset_code,
            name,
            serial_number,
            barcode_status,
            locations(name)
        `)
        .in("id", ids);

    if (error) {
        console.error("Error fetching assets by IDs:", error);
        return [];
    }

    return data || [];
}

export async function getAllAssetIds(filters: {
    search?: string;
    status?: string;
    categoryId?: string;
    barcodeStatus?: string;
}): Promise<string[]> {
    const supabase = createAdminClient();
    const { unitScope } = await getServerUnitScope();
    const { search, status, categoryId, barcodeStatus } = filters;

    let query = supabase.from("assets").select("id").eq("unit_scope", unitScope);

    if (search) {
        const terms = search.trim().split(/\s+/);
        for (const term of terms) {
            const { data: locations } = await supabase
                .from("locations")
                .select("id")
                .ilike("name", `%${term}%`);

            const locIds = locations?.map(l => l.id) || [];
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

    if (categoryId && categoryId !== "all") {
        query = query.eq("category_id", categoryId);
    }

    if (barcodeStatus && barcodeStatus !== "all") {
        query = query.eq("barcode_status", barcodeStatus);
    }

    const { data, error } = await query;

    if (error) {
        console.error("Error fetching all asset IDs:", error);
        return [];
    }

    return data?.map(asset => asset.id) || [];
}

export async function getAllAssetsForExport(filters: {
    search?: string;
    status?: string;
    categoryId?: string;
    barcodeStatus?: string;
}): Promise<any[]> {
    const supabase = createAdminClient();
    const { unitScope } = await getServerUnitScope();
    const { search, status, categoryId, barcodeStatus } = filters;

    // Cache location IDs matching search terms to avoid re-querying in pagination loop
    const searchTerms = search?.trim() ? search.trim().split(/\s+/) : [];
    const termLocationMap: Record<string, string[]> = {};

    if (searchTerms.length > 0) {
        for (const term of searchTerms) {
            const { data: locations } = await supabase
                .from("locations")
                .select("id")
                .ilike("name", `%${term}%`);

            termLocationMap[term] = locations?.map(l => l.id) || [];
        }
    }

    const selectFields = `
        id,
        asset_code,
        name,
        serial_number,
        purchase_date,
        useful_life_years,
        status,
        ownership_status,
        barcode_status,
        parent_asset_id,
        connection_note,
        asset_categories(name),
        locations(name),
        profiles:assigned_to(id, full_name, username)
    `;

    let allAssets: any[] = [];
    const pageSize = 1000;
    let page = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from("assets")
            .select(selectFields)
            .eq("unit_scope", unitScope);

        if (searchTerms.length > 0) {
            for (const term of searchTerms) {
                const locIds = termLocationMap[term] || [];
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

        if (categoryId && categoryId !== "all") {
            query = query.eq("category_id", categoryId);
        }

        if (barcodeStatus && barcodeStatus !== "all") {
            query = query.eq("barcode_status", barcodeStatus);
        }

        const from = page * pageSize;
        const to = from + pageSize - 1;

        const { data, error } = await query
            .order("created_at", { ascending: false })
            .range(from, to);

        if (error) {
            console.error("Error fetching assets for export:", error);
            throw new Error(error.message);
        }

        if (data && data.length > 0) {
            allAssets = allAssets.concat(data);
            if (data.length < pageSize) {
                hasMore = false;
            } else {
                page++;
            }
        } else {
            hasMore = false;
        }
    }

    const parentIds = Array.from(
        new Set(allAssets.map((a) => a.parent_asset_id).filter(Boolean))
    ) as string[];
    const parentMap = new Map<string, { asset_code: string; name: string }>();

    if (parentIds.length > 0) {
        const { data: parents } = await supabase
            .from("assets")
            .select("id, asset_code, name")
            .in("id", parentIds);
        for (const p of parents || []) {
            parentMap.set(p.id, { asset_code: p.asset_code, name: p.name });
        }
    }

    return allAssets.map((a) => ({
        ...a,
        parent_asset: a.parent_asset_id ? parentMap.get(a.parent_asset_id) || null : null,
    }));
}
