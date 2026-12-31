import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UnitScope } from "@/lib/unit-scope";

const TOKEN_TTL_HOURS = 48;

export function hashActionToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function createTicketActionToken({
    ticketId,
    technicianId,
}: {
    ticketId: string;
    technicianId: string;
}): Promise<{ rawToken: string; expiresAt: string } | null> {
    try {
        const supabase = createAdminClient();
        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = hashActionToken(rawToken);
        const expiresAt = new Date(Date.now() + TOKEN_TTL_HOURS * 3600 * 1000).toISOString();

        const { error } = await supabase.from("ticket_action_tokens").insert({
            token_hash: tokenHash,
            ticket_id: ticketId,
            technician_id: technicianId,
            expires_at: expiresAt,
        });

        if (error) {
            console.error("Failed to create ticket_action_token:", error);
            return null;
        }

        return { rawToken, expiresAt };
    } catch (err) {
        console.error("createTicketActionToken error:", err);
        return null;
    }
}

export interface TicketCompletionContext {
    status: "valid" | "not_found" | "expired" | "used" | "already_resolved";
    tokenId?: string;
    ticket?: {
        id: string;
        shortCode: string;
        title: string;
        description: string | null;
        category: string;
        priority: string;
        status: string;
        unitScope: UnitScope;
        locationName: string | null;
        assetId: string | null;
        assetName: string | null;
        createdBy: string | null;
        requesterId: string | null;
    };
    technician?: {
        id: string;
        fullName: string;
    };
    categories?: { slug: string; name: string }[];
    items?: { id: string; name: string; unit: string; stock_quantity: number; price: number }[];
    assets?: { id: string; name: string; asset_code: string; locationName: string | null }[];
}

export async function getTicketCompletionContextByToken(
    rawToken: string
): Promise<TicketCompletionContext> {
    try {
        const supabase = createAdminClient();
        const tokenHash = hashActionToken(rawToken);

        const { data: tokenRow, error: tokErr } = await supabase
            .from("ticket_action_tokens")
            .select("id, ticket_id, technician_id, expires_at, used_at")
            .eq("token_hash", tokenHash)
            .maybeSingle();

        if (tokErr || !tokenRow) {
            return { status: "not_found" };
        }
        if (tokenRow.used_at) {
            return { status: "used" };
        }
        if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
            return { status: "expired" };
        }

        const [{ data: ticket }, { data: tech }] = await Promise.all([
            supabase
                .from("tickets")
                .select(`
                    id,
                    title,
                    description,
                    category,
                    priority,
                    status,
                    unit_scope,
                    asset_id,
                    created_by,
                    requester_id,
                    location:locations(name),
                    asset:assets(id, name, asset_code)
                `)
                .eq("id", tokenRow.ticket_id)
                .single(),
            supabase
                .from("profiles")
                .select("id, full_name")
                .eq("id", tokenRow.technician_id)
                .single(),
        ]);

        if (!ticket) {
            return { status: "not_found" };
        }
        if (ticket.status === "resolved" || ticket.status === "closed") {
            return { status: "already_resolved" };
        }

        const unitScope = (ticket.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;

        const [{ data: categories }, { data: items }, { data: assets }] = await Promise.all([
            supabase
                .from("ticket_categories")
                .select("slug, name")
                .eq("unit_scope", unitScope)
                .eq("is_active", true)
                .order("sort_order", { ascending: true }),
            supabase
                .from("atk_items")
                .select("id, name, unit, stock_quantity, price")
                .eq("unit_scope", unitScope)
                .eq("is_active", true)
                .order("name", { ascending: true }),
            supabase
                .from("assets")
                .select("id, name, asset_code, locations(name)")
                .eq("unit_scope", unitScope)
                .not("status", "in", '("damage","disposed")')
                .order("name", { ascending: true })
                .limit(250),
        ]);

        const locRel = ticket.location as unknown as { name?: string } | { name?: string }[] | null;
        const locationName = Array.isArray(locRel) ? locRel[0]?.name || null : locRel?.name || null;

        const assetRel = ticket.asset as unknown as
            | { id?: string; name?: string; asset_code?: string }
            | { id?: string; name?: string; asset_code?: string }[]
            | null;
        const assetObj = Array.isArray(assetRel) ? assetRel[0] : assetRel;

        return {
            status: "valid",
            tokenId: tokenRow.id,
            ticket: {
                id: ticket.id,
                shortCode: ticket.id.slice(0, 8).toUpperCase(),
                title: ticket.title,
                description: ticket.description,
                category: ticket.category,
                priority: ticket.priority,
                status: ticket.status,
                unitScope,
                locationName,
                assetId: ticket.asset_id,
                assetName: assetObj?.name ? `${assetObj.name} (${assetObj.asset_code})` : null,
                createdBy: ticket.created_by,
                requesterId: ticket.requester_id,
            },
            technician: {
                id: tokenRow.technician_id,
                fullName: tech?.full_name || "Teknisi",
            },
            categories: categories || [],
            items: (items || []).map((i) => ({
                id: i.id,
                name: i.name,
                unit: i.unit || "pcs",
                stock_quantity: typeof i.stock_quantity === "number" ? i.stock_quantity : 0,
                price: typeof i.price === "number" ? i.price : 0,
            })),
            assets: (assets || []).map((a) => {
                const aLoc = a.locations as unknown as { name?: string } | { name?: string }[] | null;
                const aLocName = Array.isArray(aLoc) ? aLoc[0]?.name || null : aLoc?.name || null;
                return {
                    id: a.id,
                    name: a.name,
                    asset_code: a.asset_code,
                    locationName: aLocName,
                };
            }),
        };
    } catch (err) {
        console.error("getTicketCompletionContextByToken error:", err);
        return { status: "not_found" };
    }
}

/**
 * Atomically consumes a one-time token so it cannot be reused.
 */
export async function consumeTicketActionToken(rawToken: string): Promise<{
    ok: boolean;
    ticketId?: string;
    technicianId?: string;
    reason?: "not_found" | "used" | "expired";
}> {
    const supabase = createAdminClient();
    const tokenHash = hashActionToken(rawToken);
    const nowIso = new Date().toISOString();

    const { data: claimed, error } = await supabase
        .from("ticket_action_tokens")
        .update({ used_at: nowIso })
        .eq("token_hash", tokenHash)
        .is("used_at", null)
        .gt("expires_at", nowIso)
        .select("ticket_id, technician_id")
        .maybeSingle();

    if (!error && claimed) {
        return {
            ok: true,
            ticketId: claimed.ticket_id,
            technicianId: claimed.technician_id,
        };
    }

    const { data: existing } = await supabase
        .from("ticket_action_tokens")
        .select("used_at, expires_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();

    if (!existing) return { ok: false, reason: "not_found" };
    if (existing.used_at) return { ok: false, reason: "used" };
    return { ok: false, reason: "expired" };
}
