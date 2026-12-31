import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { consumeTicketActionToken } from "@/lib/tickets/action-token";
import { completeTicketCore } from "@/lib/tickets/complete-ticket-core";
import { createEmergencyPurchaseForTicket } from "@/lib/atk/emergency-purchase";
import {
    generateBaNumber,
    generateBaSignToken,
    getTicketBaDetails,
} from "@/lib/tickets/ba-helper";
import { formatPhoneNumber, sendWhatsAppMessage } from "@/lib/fonnte/client";
import type { MatchedSparepart, UnmatchedSparepart } from "@/lib/atk/resolve-spareparts-ai";
import type { UnitScope } from "@/lib/unit-scope";

interface CompletePayload {
    token: string;
    resolutionNotes?: string;
    category?: string;
    repairType?: string;
    assetId?: string;
    parts?: { item_id: string; quantity: number; emergency_unit_price?: number }[];
    emergencyNewItems?: { name: string; unit?: string; quantity: number; unit_price: number }[];
}

function toNumericTicketCode(uuid: string): string {
    const hex8 = uuid.replace(/-/g, "").slice(0, 8);
    const num = Number.parseInt(hex8, 16);
    if (Number.isNaN(num)) return uuid.slice(0, 8).toUpperCase();
    return String(num).padStart(10, "0");
}

function extractPhoneFromDescription(description: string | null): string | null {
    if (!description) return null;
    const match = description.match(/Pengirim\s*\(WA\)\s*:\s*(\+?\d[\d\s-]{7,18})/i);
    if (!match?.[1]) return null;
    const digits = match[1].replace(/\D/g, "");
    return digits.length >= 9 ? formatPhoneNumber(digits) : null;
}

export async function POST(request: NextRequest) {
    try {
        const body = (await request.json()) as CompletePayload;
        if (!body.token) {
            return NextResponse.json({ error: "Token tidak ditemukan" }, { status: 400 });
        }

        const consumed = await consumeTicketActionToken(body.token);
        if (!consumed.ok || !consumed.ticketId || !consumed.technicianId) {
            const msg =
                consumed.reason === "used"
                    ? "Link ini sudah digunakan untuk menyelesaikan tiket."
                    : consumed.reason === "expired"
                      ? "Link sudah kedaluwarsa (lebih dari 48 jam)."
                      : "Link tidak valid.";
            return NextResponse.json({ error: msg }, { status: 400 });
        }

        const supabase = createAdminClient();
        const { data: ticketRow } = await supabase
            .from("tickets")
            .select("id, title, description, unit_scope, requester_id, created_by")
            .eq("id", consumed.ticketId)
            .single();

        if (!ticketRow) {
            return NextResponse.json({ error: "Tiket tidak ditemukan" }, { status: 404 });
        }

        const ticketUnit = (ticketRow.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;
        const validParts = (body.parts || []).filter((p) => p.item_id && p.quantity > 0);
        const newEmergencyItems = (body.emergencyNewItems || []).filter(
            (n) => n.name.trim() && n.quantity > 0
        );

        let extraPartsFromNewItems: { item_id: string; quantity: number }[] = [];

        if (validParts.length > 0 || newEmergencyItems.length > 0) {
            const matchedShortfallParts: MatchedSparepart[] = [];
            if (validParts.length > 0) {
                const { data: dbItems } = await supabase
                    .from("atk_items")
                    .select("id, name, unit, stock_quantity, price")
                    .in(
                        "id",
                        validParts.map((p) => p.item_id)
                    );

                const itemMap = new Map((dbItems || []).map((i) => [i.id, i]));
                for (const p of validParts) {
                    const row = itemMap.get(p.item_id);
                    if (!row) continue;
                    const stockQty = typeof row.stock_quantity === "number" ? row.stock_quantity : 0;
                    if (stockQty < p.quantity) {
                        matchedShortfallParts.push({
                            item_id: row.id,
                            name: row.name,
                            unit: row.unit || "pcs",
                            quantity: p.quantity,
                            stockQuantity: stockQty,
                            price: typeof row.price === "number" ? row.price : 0,
                            unitPriceOverride:
                                typeof p.emergency_unit_price === "number" && p.emergency_unit_price > 0
                                    ? p.emergency_unit_price
                                    : null,
                            lowStockWarning: true,
                        });
                    }
                }
            }

            const unmatchedForEmergency: UnmatchedSparepart[] = newEmergencyItems.map((n) => ({
                name: n.name.trim(),
                unit: n.unit?.trim() || "pcs",
                quantity: n.quantity,
                unitPrice: Math.max(0, Math.round(n.unit_price || 0)),
            }));

            if (matchedShortfallParts.length > 0 || unmatchedForEmergency.length > 0) {
                const emergRes = await createEmergencyPurchaseForTicket({
                    ticketId: consumed.ticketId,
                    ticketShortCode: consumed.ticketId.slice(0, 8).toUpperCase(),
                    unitScope: ticketUnit,
                    performedByUserId: consumed.technicianId,
                    matchedParts: matchedShortfallParts,
                    unmatchedItems: unmatchedForEmergency,
                    notes: body.resolutionNotes,
                });

                if (!emergRes.success) {
                    return NextResponse.json(
                        { error: emergRes.error || "Gagal mencatat pembelian dadakan" },
                        { status: 500 }
                    );
                }
                extraPartsFromNewItems = emergRes.createdItemIds;
            }
        }

        const result = await completeTicketCore({
            ticketId: consumed.ticketId,
            performedByUserId: consumed.technicianId,
            resolutionNotes: body.resolutionNotes?.trim() || "Diselesaikan melalui link WhatsApp",
            repairType: body.repairType,
            category: body.category,
            assetId: body.assetId || undefined,
            parts: [
                ...validParts.map((p) => ({ item_id: p.item_id, quantity: p.quantity })),
                ...extraPartsFromNewItems,
            ],
            assignIfUnassigned: true,
        });

        if (!result.success) {
            return NextResponse.json({ error: result.error || "Gagal menyelesaikan tiket" }, { status: 500 });
        }

        // Generate BA Number & 1-time BA Sign Token
        const baNumber = generateBaNumber(consumed.ticketId, ticketUnit);
        const { rawToken: baSignToken, tokenHash: baSignTokenHash } = generateBaSignToken();

        await supabase
            .from("tickets")
            .update({
                ba_number: baNumber,
                ba_sign_token_hash: baSignTokenHash,
            })
            .eq("id", consumed.ticketId);

        const appBaseUrl =
            process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || request.nextUrl.origin;
        const baSignUrl = `${appBaseUrl}/public/ticket-ba/${consumed.ticketId}?sign=${baSignToken}`;

        // Send DM confirmation to User / Requester (with BA signature link)
        try {
            const [{ data: techProfile }, requesterProfileRes] = await Promise.all([
                supabase
                    .from("profiles")
                    .select("full_name")
                    .eq("id", consumed.technicianId)
                    .single(),
                ticketRow.requester_id || ticketRow.created_by
                    ? supabase
                          .from("profiles")
                          .select("whatsapp_phone")
                          .eq("id", ticketRow.requester_id || ticketRow.created_by)
                          .single()
                    : Promise.resolve({ data: null }),
            ]);

            const requesterWaPhone =
                extractPhoneFromDescription(ticketRow.description) ||
                (requesterProfileRes.data?.whatsapp_phone
                    ? formatPhoneNumber(requesterProfileRes.data.whatsapp_phone)
                    : null);

            if (requesterWaPhone) {
                const numericId = toNumericTicketCode(ticketRow.id);
                const techName = techProfile?.full_name || "Teknisi";
                const notes = body.resolutionNotes?.trim() || "Selesai ditangani";
                const partsText =
                    result.recordedParts.length > 0
                        ? `\n\n🧰 *Sparepart digunakan:*\n${result.recordedParts
                              .map((p) => `• ${p.name} × ${p.quantity} ${p.unit}`)
                              .join("\n")}`
                        : "";

                await sendWhatsAppMessage({
                    target: requesterWaPhone,
                    message: `✅ *TIKET ANDA TELAH SELESAI DITANGANI*\n\n🆔 *ID Tiket:*\n${numericId}\n\n📋 *Tiket:* ${ticketRow.title}\n👷 *Teknisi:* ${techName}\n📝 *Tindakan:* ${notes}${partsText}\n\n✍️ *Tanda Tangani Berita Acara (BA):*\n${baSignUrl}\n\nTerima kasih telah menggunakan layanan SI-Mantap.`,
                });
            }
        } catch (notifyErr) {
            console.warn("Failed to notify requester via WA DM:", notifyErr);
        }

        const baDetails = await getTicketBaDetails(consumed.ticketId, baSignToken);

        return NextResponse.json({
            success: true,
            recordedParts: result.recordedParts,
            baSignToken,
            baDetails,
        });
    } catch (error) {
        console.error("Public ticket-complete POST error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Terjadi kesalahan server" },
            { status: 500 }
        );
    }
}
