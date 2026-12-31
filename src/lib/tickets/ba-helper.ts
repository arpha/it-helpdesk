import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UnitScope } from "@/lib/unit-scope";

export function generateBaNumber(ticketId: string, unitScope: UnitScope, date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const unitCode = unitScope === "ipsrs" ? "IPSRS" : "SIMRS";
    const suffix = ticketId.replace(/-/g, "").slice(0, 6).toUpperCase();
    return `BA/${unitCode}/${year}/${month}/${suffix}`;
}

export function generateBaSignToken(): { rawToken: string; tokenHash: string } {
    const rawToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    return { rawToken, tokenHash };
}

export function hashBaSignToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function uploadBaSignaturePng({
    ticketId,
    dataUrl,
}: {
    ticketId: string;
    dataUrl: string;
}): Promise<{ url: string | null; error?: string }> {
    try {
        const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, "");
        const buffer = Buffer.from(base64Data, "base64");
        if (buffer.length < 100) {
            return { url: null, error: "Tanda tangan kosong" };
        }

        const supabase = createAdminClient();
        const filePath = `ba_signatures/${ticketId}_${Date.now()}.png`;

        const { error: uploadError } = await supabase.storage
            .from("images")
            .upload(filePath, buffer, {
                contentType: "image/png",
                upsert: true,
            });

        if (uploadError) {
            return { url: null, error: uploadError.message };
        }

        const { data: urlData } = supabase.storage.from("images").getPublicUrl(filePath);
        return { url: urlData.publicUrl };
    } catch (err) {
        return {
            url: null,
            error: err instanceof Error ? err.message : "Gagal mengunggah tanda tangan",
        };
    }
}

export interface TicketBaDetails {
    id: string;
    shortCode: string;
    baNumber: string;
    title: string;
    description: string | null;
    category: string;
    priority: string;
    status: string;
    unitScope: UnitScope;
    locationName: string | null;
    assetName: string | null;
    resolutionNotes: string | null;
    resolvedAt: string | null;
    technicianName: string;
    requesterName: string | null;
    requesterSignedName: string | null;
    requesterSignatureUrl: string | null;
    requesterSignedAt: string | null;
    canSignWithToken: boolean;
    parts: { name: string; unit: string; quantity: number }[];
}

export async function getTicketBaDetails(
    ticketId: string,
    signToken?: string
): Promise<TicketBaDetails | null> {
    try {
        const supabase = createAdminClient();
        const { data: ticket, error } = await supabase
            .from("tickets")
            .select(`
                id,
                title,
                description,
                category,
                priority,
                status,
                unit_scope,
                resolution_notes,
                resolved_at,
                ba_number,
                requester_signed_name,
                requester_signature_url,
                requester_signed_at,
                ba_sign_token_hash,
                location:locations(name),
                asset:assets(name, asset_code),
                assignee:profiles!tickets_assigned_to_fkey(full_name),
                resolver:profiles!tickets_resolved_by_fkey(full_name),
                requester:profiles!tickets_requester_id_fkey(full_name)
            `)
            .eq("id", ticketId)
            .maybeSingle();

        if (error || !ticket) return null;

        const { data: partsRows } = await supabase
            .from("ticket_parts")
            .select("quantity, item:atk_items(name, unit)")
            .eq("ticket_id", ticketId);

        const unitScope = (ticket.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;
        const locRel = ticket.location as unknown as { name?: string } | { name?: string }[] | null;
        const locationName = Array.isArray(locRel) ? locRel[0]?.name || null : locRel?.name || null;

        const assetRel = ticket.asset as unknown as
            | { name?: string; asset_code?: string }
            | { name?: string; asset_code?: string }[]
            | null;
        const assetObj = Array.isArray(assetRel) ? assetRel[0] : assetRel;

        const resolverRel = ticket.resolver as unknown as { full_name?: string } | { full_name?: string }[] | null;
        const assigneeRel = ticket.assignee as unknown as { full_name?: string } | { full_name?: string }[] | null;
        const requesterRel = ticket.requester as unknown as { full_name?: string } | { full_name?: string }[] | null;

        const technicianName =
            (Array.isArray(resolverRel) ? resolverRel[0]?.full_name : resolverRel?.full_name) ||
            (Array.isArray(assigneeRel) ? assigneeRel[0]?.full_name : assigneeRel?.full_name) ||
            "Teknisi";

        const requesterNameFromProfile = Array.isArray(requesterRel)
            ? requesterRel[0]?.full_name || null
            : requesterRel?.full_name || null;

        const pelaporMatch = ticket.description?.match(/Pelapor\s*:\s*(.+)/i);
        const requesterName = requesterNameFromProfile || pelaporMatch?.[1]?.trim() || null;

        const canSignWithToken = Boolean(
            signToken &&
                !ticket.requester_signature_url &&
                ticket.ba_sign_token_hash &&
                hashBaSignToken(signToken) === ticket.ba_sign_token_hash
        );

        const parts = (partsRows || []).map((row) => {
            const itemRel = row.item as unknown as { name?: string; unit?: string } | { name?: string; unit?: string }[] | null;
            const itemObj = Array.isArray(itemRel) ? itemRel[0] : itemRel;
            return {
                name: itemObj?.name || "Material",
                unit: itemObj?.unit || "pcs",
                quantity: row.quantity,
            };
        });

        return {
            id: ticket.id,
            shortCode: ticket.id.slice(0, 8).toUpperCase(),
            baNumber:
                ticket.ba_number ||
                generateBaNumber(
                    ticket.id,
                    unitScope,
                    ticket.resolved_at ? new Date(ticket.resolved_at) : new Date()
                ),
            title: ticket.title,
            description: ticket.description,
            category: ticket.category,
            priority: ticket.priority,
            status: ticket.status,
            unitScope,
            locationName,
            assetName: assetObj?.name ? `${assetObj.name} (${assetObj.asset_code})` : null,
            resolutionNotes: ticket.resolution_notes,
            resolvedAt: ticket.resolved_at,
            technicianName,
            requesterName,
            requesterSignedName: ticket.requester_signed_name,
            requesterSignatureUrl: ticket.requester_signature_url,
            requesterSignedAt: ticket.requester_signed_at,
            canSignWithToken,
            parts,
        };
    } catch (err) {
        console.error("getTicketBaDetails error:", err);
        return null;
    }
}
