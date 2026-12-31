import { createAdminClient } from "@/lib/supabase/admin";

export interface TicketPartUsageInput {
    item_id: string;
    quantity: number;
}

export interface CompleteTicketCoreInput {
    ticketId: string;
    performedByUserId: string;
    resolutionNotes?: string;
    repairType?: string;
    category?: string;
    assetId?: string;
    parts?: TicketPartUsageInput[];
    assignIfUnassigned?: boolean;
}

export interface RecordedPartSummary {
    itemId: string;
    name: string;
    unit: string;
    quantity: number;
    remainingStock: number | null;
}

export interface CompleteTicketCoreResult {
    success: boolean;
    error?: string;
    recordedParts: RecordedPartSummary[];
}

function mapMaintenanceType(
    repairType?: string
): "repair" | "upgrade" | "cleaning" | "inspection" {
    if (!repairType) return "repair";
    const lower = repairType.toLowerCase();
    if (
        lower.includes("upgrade") ||
        lower.includes("migration") ||
        lower.includes("update") ||
        lower.includes("patching")
    ) {
        return "upgrade";
    }
    if (
        lower.includes("cleaning") ||
        lower.includes("sanitization") ||
        lower.includes("cleanup")
    ) {
        return "cleaning";
    }
    if (
        lower.includes("inspection") ||
        lower.includes("troubleshoot") ||
        lower.includes("optimization")
    ) {
        return "inspection";
    }
    return "repair";
}

/**
 * Shared ticket completion logic used by both the Web dashboard and WhatsApp #selesai.
 * Resolves the ticket, records spareparts in ticket_parts + approved atk_requests,
 * and logs asset_maintenance if an asset is linked.
 */
export async function completeTicketCore(
    input: CompleteTicketCoreInput
): Promise<CompleteTicketCoreResult> {
    try {
        const supabase = createAdminClient();
        const nowIso = new Date().toISOString();

        const { data: ticket, error: ticketError } = await supabase
            .from("tickets")
            .select("asset_id, location_id, created_by, requester_id, assigned_to, unit_scope")
            .eq("id", input.ticketId)
            .single();

        if (ticketError || !ticket) {
            return {
                success: false,
                error: ticketError?.message || "Tiket tidak ditemukan",
                recordedParts: [],
            };
        }

        // 1. Update ticket status to resolved
        const ticketUpdateData: Record<string, unknown> = {
            status: "resolved",
            resolution_notes: input.resolutionNotes,
            resolved_at: nowIso,
            resolved_by: input.performedByUserId,
            updated_at: nowIso,
        };
        if (input.category) {
            ticketUpdateData.category = input.category;
        }
        if (input.assignIfUnassigned && !ticket.assigned_to) {
            ticketUpdateData.assigned_to = input.performedByUserId;
        }

        const { error: updateError } = await supabase
            .from("tickets")
            .update(ticketUpdateData)
            .eq("id", input.ticketId);

        if (updateError) {
            return { success: false, error: updateError.message, recordedParts: [] };
        }

        const validParts = (input.parts || []).filter((p) => p.item_id && p.quantity > 0);
        const recordedParts: RecordedPartSummary[] = [];

        // 2. Record spareparts / ATK usage
        if (validParts.length > 0) {
            const ticketParts = validParts.map((p) => ({
                ticket_id: input.ticketId,
                item_id: p.item_id,
                quantity: p.quantity,
            }));

            await supabase.from("ticket_parts").insert(ticketParts);

            const assetIdForLocation = ticket.asset_id || input.assetId;
            let requestLocationId: string | null = ticket.location_id || null;

            if (assetIdForLocation) {
                const { data: asset } = await supabase
                    .from("assets")
                    .select("location_id")
                    .eq("id", assetIdForLocation)
                    .single();
                if (asset?.location_id) {
                    requestLocationId = asset.location_id;
                }
            }

            const { data: atkRequest, error: atkError } = await supabase
                .from("atk_requests")
                .insert({
                    requester_id: ticket.requester_id || ticket.created_by || input.performedByUserId,
                    ticket_id: input.ticketId,
                    location_id: requestLocationId,
                    unit_scope: ticket.unit_scope || "simrs",
                    notes: "From Ticket - Auto generated",
                    status: "approved",
                    approved_by: input.performedByUserId,
                    approved_at: nowIso,
                })
                .select("id")
                .single();

            if (atkError) {
                console.error("Failed to create ATK request:", atkError);
            }

            if (atkRequest) {
                const requestItems = validParts.map((p) => ({
                    request_id: atkRequest.id,
                    item_id: p.item_id,
                    quantity: p.quantity,
                    approved_quantity: p.quantity,
                }));

                await supabase.from("atk_request_items").insert(requestItems);
            }
        }

        // 3. Fetch item metadata & record maintenance if asset is linked
        const assetId = ticket.asset_id || input.assetId;
        if (validParts.length > 0 || assetId) {
            let totalCost = 0;
            let partsDescription = "";

            if (validParts.length > 0) {
                const itemIds = validParts.map((p) => p.item_id);
                const { data: items } = await supabase
                    .from("atk_items")
                    .select("id, name, unit, price, stock_quantity")
                    .in("id", itemIds);

                const itemMap = new Map(items?.map((i) => [i.id, i]) || []);
                const partDetails: string[] = [];

                for (const p of validParts) {
                    const item = itemMap.get(p.item_id);
                    if (item) {
                        const partCost = (item.price || 0) * p.quantity;
                        totalCost += partCost;
                        partDetails.push(`${item.name} x${p.quantity} = Rp${partCost.toLocaleString()}`);
                        recordedParts.push({
                            itemId: item.id,
                            name: item.name,
                            unit: item.unit || "pcs",
                            quantity: p.quantity,
                            remainingStock:
                                typeof item.stock_quantity === "number" ? item.stock_quantity : null,
                        });
                    }
                }
                partsDescription = `Parts used:\n${partDetails.join("\n")}`;
            }

            if (assetId) {
                if (input.assetId && !ticket.asset_id) {
                    await supabase
                        .from("tickets")
                        .update({ asset_id: input.assetId })
                        .eq("id", input.ticketId);
                }

                await supabase.from("asset_maintenance").insert({
                    asset_id: assetId,
                    unit_scope: ticket.unit_scope || "simrs",
                    type: mapMaintenanceType(input.repairType),
                    description: input.repairType
                        ? `[${input.repairType}] ${input.resolutionNotes || "Ticket resolved"}`
                        : `Ticket resolution: ${input.resolutionNotes || "Completed"}`,
                    notes: partsDescription,
                    performed_by: input.performedByUserId,
                    performed_at: nowIso,
                    cost: totalCost,
                });
            }
        }

        return { success: true, recordedParts };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
            recordedParts: [],
        };
    }
}
