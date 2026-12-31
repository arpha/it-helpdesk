import { createAdminClient } from "@/lib/supabase/admin";
import type { UnitScope } from "@/lib/unit-scope";
import type { MatchedSparepart, UnmatchedSparepart } from "./resolve-spareparts-ai";

export interface EmergencyPurchasedLine {
    itemId: string;
    name: string;
    unit: string;
    purchasedQty: number;
    unitPrice: number;
    subtotal: number;
    isNewItem: boolean;
}

export interface EmergencyPurchaseResult {
    success: boolean;
    purchaseId?: string;
    purchasedLines: EmergencyPurchasedLine[];
    createdItemIds: { item_id: string; quantity: number }[];
    error?: string;
}

/**
 * Records an emergency purchase (pembelian dadakan) for shortfall or newly bought
 * spareparts when completing a ticket, topping up stock before ticket consumption.
 */
export async function createEmergencyPurchaseForTicket({
    ticketId,
    ticketShortCode,
    unitScope,
    performedByUserId,
    matchedParts,
    unmatchedItems,
    notes,
}: {
    ticketId: string;
    ticketShortCode: string;
    unitScope: UnitScope;
    performedByUserId: string;
    matchedParts: MatchedSparepart[];
    unmatchedItems: UnmatchedSparepart[];
    notes?: string;
}): Promise<EmergencyPurchaseResult> {
    try {
        const supabase = createAdminClient();
        const nowIso = new Date().toISOString();

        const itemsToBuy: {
            itemId: string;
            name: string;
            unit: string;
            qty: number;
            unitPrice: number;
            currentStock: number;
            isNewItem: boolean;
        }[] = [];

        // 1. Shortfall from existing atk_items
        for (const p of matchedParts) {
            const shortfall = Math.max(0, p.quantity - Math.max(0, p.stockQuantity));
            if (shortfall > 0) {
                itemsToBuy.push({
                    itemId: p.item_id,
                    name: p.name,
                    unit: p.unit,
                    qty: shortfall,
                    unitPrice: p.unitPriceOverride ?? p.price ?? 0,
                    currentStock: Math.max(0, p.stockQuantity),
                    isNewItem: false,
                });
            }
        }

        // 2. Auto-register unmatched items into atk_items for emergency purchase
        const createdItemIds: { item_id: string; quantity: number }[] = [];
        for (const u of unmatchedItems) {
            const { data: createdItem, error: createItemErr } = await supabase
                .from("atk_items")
                .insert({
                    name: u.name,
                    unit: u.unit || "pcs",
                    price: u.unitPrice || 0,
                    stock_quantity: 0,
                    min_stock: 1,
                    is_active: true,
                    unit_scope: unitScope,
                })
                .select("id, name, unit")
                .single();

            if (!createItemErr && createdItem) {
                createdItemIds.push({ item_id: createdItem.id, quantity: u.quantity });
                itemsToBuy.push({
                    itemId: createdItem.id,
                    name: createdItem.name,
                    unit: createdItem.unit || "pcs",
                    qty: u.quantity,
                    unitPrice: u.unitPrice || 0,
                    currentStock: 0,
                    isNewItem: true,
                });
            }
        }

        if (itemsToBuy.length === 0) {
            return { success: true, purchasedLines: [], createdItemIds: [] };
        }

        const totalAmount = itemsToBuy.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
        const title = `[Pembelian Dadakan] Tiket ${ticketShortCode}`;
        const fullNotes = notes
            ? `Pembelian dadakan via WhatsApp untuk tiket ${ticketShortCode}. Catatan: ${notes}`
            : `Pembelian dadakan via WhatsApp untuk tiket ${ticketShortCode}`;

        // 3. Create atk_purchase_requests (with fallback if migration columns aren't applied yet)
        let purchaseId: string | null = null;
        const { data: purchaseWithMeta, error: metaErr } = await supabase
            .from("atk_purchase_requests")
            .insert({
                title,
                notes: fullNotes,
                total_amount: totalAmount,
                status: "success",
                unit_scope: unitScope,
                is_emergency: true,
                ticket_id: ticketId,
                created_by: performedByUserId,
                approved_by: performedByUserId,
                approved_at: nowIso,
            })
            .select("id")
            .single();

        if (!metaErr && purchaseWithMeta) {
            purchaseId = purchaseWithMeta.id;
        } else {
            const { data: purchaseFallback, error: fallbackErr } = await supabase
                .from("atk_purchase_requests")
                .insert({
                    title,
                    notes: fullNotes,
                    total_amount: totalAmount,
                    status: "success",
                    unit_scope: unitScope,
                    created_by: performedByUserId,
                    approved_by: performedByUserId,
                    approved_at: nowIso,
                })
                .select("id")
                .single();

            if (fallbackErr || !purchaseFallback) {
                return {
                    success: false,
                    error: fallbackErr?.message || metaErr?.message || "Gagal membuat pembelian dadakan",
                    purchasedLines: [],
                    createdItemIds: [],
                };
            }
            purchaseId = purchaseFallback.id;
        }

        // 4. Insert atk_purchase_items
        const purchaseItemsPayload = itemsToBuy.map((i) => ({
            purchase_id: purchaseId,
            item_id: i.itemId,
            quantity: i.qty,
            price: i.unitPrice,
            subtotal: i.qty * i.unitPrice,
        }));
        await supabase.from("atk_purchase_items").insert(purchaseItemsPayload);

        // 5. Record stock-in history & update stock_quantity so stock won't go negative
        const purchasedLines: EmergencyPurchasedLine[] = [];
        for (const i of itemsToBuy) {
            await supabase.from("atk_stock_history").insert({
                item_id: i.itemId,
                type: "in",
                quantity: i.qty,
                reference_id: purchaseId,
                notes: `Pembelian dadakan (Tiket ${ticketShortCode})`,
                created_by: performedByUserId,
                unit_scope: unitScope,
            });

            await supabase
                .from("atk_items")
                .update({ stock_quantity: i.currentStock + i.qty })
                .eq("id", i.itemId);

            purchasedLines.push({
                itemId: i.itemId,
                name: i.name,
                unit: i.unit,
                purchasedQty: i.qty,
                unitPrice: i.unitPrice,
                subtotal: i.qty * i.unitPrice,
                isNewItem: i.isNewItem,
            });
        }

        return {
            success: true,
            purchaseId: purchaseId ?? undefined,
            purchasedLines,
            createdItemIds,
        };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
            purchasedLines: [],
            createdItemIds: [],
        };
    }
}
