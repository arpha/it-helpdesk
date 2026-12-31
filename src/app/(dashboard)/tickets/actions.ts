"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { getTechnicianRolesForUnit, resolveEffectiveUnit, UnitScope } from "@/lib/unit-scope";
import { completeTicketCore } from "@/lib/tickets/complete-ticket-core";
import { createEmergencyPurchaseForTicket } from "@/lib/atk/emergency-purchase";
import type { MatchedSparepart, UnmatchedSparepart } from "@/lib/atk/resolve-spareparts-ai";
import { revalidatePath } from "next/cache";

type CreateTicketInput = {
    title: string;
    description?: string;
    category: string;
    priority: string;
    location_id?: string;
    asset_id?: string;
    requester_id?: string; // ID pelapor (jika admin buat untuk orang lain)
    unit_scope?: UnitScope;
};

type TicketPartInput = {
    item_id: string;
    quantity: number;
    emergency_unit_price?: number;
};

type EmergencyNewItemInput = {
    name: string;
    unit?: string;
    quantity: number;
    unit_price: number;
};

type UpdateTicketInput = {
    id: string;
    title?: string;
    description?: string;
    category?: string;
    priority?: string;
    status?: string;
    assigned_to?: string;
    location_id?: string;
    asset_id?: string;
    requester_id?: string;
    parts?: TicketPartInput[];
    emergency_new_items?: EmergencyNewItemInput[];
};

type CompleteTicketInput = {
    id: string;
    resolution_notes?: string;
    repair_type?: string;
    category?: string;
    asset_id?: string;
    parts?: TicketPartInput[];
    emergency_new_items?: EmergencyNewItemInput[];
};

type ActionResult = {
    success: boolean;
    error?: string;
    id?: string;
};

// Get technician using Round Robin (giliran berdasarkan tugas terakhir) per unit_scope
async function getRoundRobinTechnician(unitScope: UnitScope): Promise<string | null> {
    const supabase = createAdminClient();
    const techRoles = getTechnicianRolesForUnit(unitScope);

    // Get all active technicians for the target unit
    const { data: technicians } = await supabase
        .from("profiles")
        .select("id")
        .in("role", techRoles)
        .neq("is_active", false);

    if (!technicians || technicians.length === 0) {
        return null;
    }

    // Get last assigned tickets in this unit to determine order
    const { data: lastAssignedTickets } = await supabase
        .from("tickets")
        .select("assigned_to, created_at")
        .eq("unit_scope", unitScope)
        .not("assigned_to", "is", null)
        .order("created_at", { ascending: false })
        .limit(100);

    const lastAssignedTimeMap = new Map<string, number>();
    technicians.forEach(t => lastAssignedTimeMap.set(t.id, 0)); // Default 0 (longest ago)

    if (lastAssignedTickets) {
        for (const ticket of lastAssignedTickets) {
            if (ticket.assigned_to && lastAssignedTimeMap.has(ticket.assigned_to)) {
                if (lastAssignedTimeMap.get(ticket.assigned_to) === 0) {
                    lastAssignedTimeMap.set(ticket.assigned_to, new Date(ticket.created_at).getTime());
                }
            }
        }
    }

    // Choose technician with oldest assignment time
    let oldestAssignmentTime = Infinity;
    let assignedId: string | null = null;
    for (const [id, lastTime] of lastAssignedTimeMap) {
        if (lastTime < oldestAssignmentTime) {
            oldestAssignmentTime = lastTime;
            assignedId = id;
        }
    }

    return assignedId;
}

export async function createTicket(input: CreateTicketInput): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Sesi telah berakhir atau Anda belum login" };
        }

        const { unitScope: serverUnit, role } = await getServerUnitScope();
        const effectiveUnit = resolveEffectiveUnit(role, input.unit_scope || serverUnit);

        // Get user's location
        const { data: profile } = await supabase
            .from("profiles")
            .select("location_id")
            .eq("id", user.id)
            .single();

        // Get technician using Round Robin (giliran) in this unit
        const assigneeId = await getRoundRobinTechnician(effectiveUnit);

        // Get requester's profile for location fallback
        const requesterId = input.requester_id || null;
        const requesterIdForLocation = requesterId || user.id;

        const { data: requesterProfile } = await supabase
            .from("profiles")
            .select("location_id, full_name")
            .eq("id", requesterIdForLocation)
            .single();

        const { data, error } = await supabase
            .from("tickets")
            .insert({
                title: input.title,
                description: input.description,
                category: input.category,
                priority: input.priority,
                status: assigneeId ? "in_progress" : "open",
                unit_scope: effectiveUnit,
                created_by: user.id, // Siapa yang input
                requester_id: requesterId, // Siapa pelapor (null jika sama dengan created_by)
                assigned_to: assigneeId,
                location_id: input.location_id || requesterProfile?.location_id || profile?.location_id,
                asset_id: input.asset_id || null,
            })
            .select("id, title, category, priority")
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/tickets");
        return { success: true, id: data.id };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

async function processEmergencyPartsForTicket({
    ticketId,
    performedByUserId,
    parts,
    emergencyNewItems,
    notes,
}: {
    ticketId: string;
    performedByUserId: string;
    parts: TicketPartInput[];
    emergencyNewItems: EmergencyNewItemInput[];
    notes?: string;
}): Promise<{ success: boolean; error?: string; extraParts: { item_id: string; quantity: number }[] }> {
    if (parts.length === 0 && emergencyNewItems.length === 0) {
        return { success: true, extraParts: [] };
    }

    const supabase = createAdminClient();
    const { data: ticketRow } = await supabase
        .from("tickets")
        .select("unit_scope")
        .eq("id", ticketId)
        .single();

    const ticketUnit = (ticketRow?.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;
    const matchedShortfallParts: MatchedSparepart[] = [];

    if (parts.length > 0) {
        const { data: dbItems } = await supabase
            .from("atk_items")
            .select("id, name, unit, stock_quantity, price")
            .in(
                "id",
                parts.map((p) => p.item_id)
            );

        const itemMap = new Map((dbItems || []).map((i) => [i.id, i]));
        for (const p of parts) {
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

    const unmatchedForEmergency: UnmatchedSparepart[] = emergencyNewItems.map((n) => ({
        name: n.name.trim(),
        unit: n.unit?.trim() || "pcs",
        quantity: n.quantity,
        unitPrice: Math.max(0, Math.round(n.unit_price || 0)),
    }));

    if (matchedShortfallParts.length === 0 && unmatchedForEmergency.length === 0) {
        return { success: true, extraParts: [] };
    }

    const emergRes = await createEmergencyPurchaseForTicket({
        ticketId,
        ticketShortCode: ticketId.slice(0, 8).toUpperCase(),
        unitScope: ticketUnit,
        performedByUserId,
        matchedParts: matchedShortfallParts,
        unmatchedItems: unmatchedForEmergency,
        notes,
    });

    if (!emergRes.success) {
        return {
            success: false,
            error: emergRes.error || "Gagal mencatat pembelian dadakan",
            extraParts: [],
        };
    }

    return { success: true, extraParts: emergRes.createdItemIds };
}

export async function updateTicket(input: UpdateTicketInput): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        const updateData: Record<string, unknown> = {};
        if (input.title) updateData.title = input.title;
        if (input.description !== undefined) updateData.description = input.description;
        if (input.category) updateData.category = input.category;
        if (input.priority) updateData.priority = input.priority;
        if (input.status) updateData.status = input.status;
        if (input.assigned_to) updateData.assigned_to = input.assigned_to;
        if (input.location_id !== undefined) updateData.location_id = input.location_id || null;
        if (input.asset_id !== undefined) updateData.asset_id = input.asset_id || null;
        if (input.requester_id !== undefined) updateData.requester_id = input.requester_id || null;

        const { error } = await supabase
            .from("tickets")
            .update(updateData)
            .eq("id", input.id);

        if (error) {
            return { success: false, error: error.message };
        }

        // Sync parts & emergency purchases if provided
        if (input.parts !== undefined || (input.emergency_new_items && input.emergency_new_items.length > 0)) {
            const authClient = await createClient();
            const { data: { user } } = await authClient.auth.getUser();

            const validParts = (input.parts || []).filter((p) => p.item_id && p.quantity > 0);
            const newEmergencyItems = (input.emergency_new_items || []).filter(
                (n) => n.name.trim() && n.quantity > 0
            );

            let extraParts: { item_id: string; quantity: number }[] = [];
            if (user && (validParts.length > 0 || newEmergencyItems.length > 0)) {
                const emerg = await processEmergencyPartsForTicket({
                    ticketId: input.id,
                    performedByUserId: user.id,
                    parts: validParts,
                    emergencyNewItems: newEmergencyItems,
                    notes: input.description,
                });
                if (!emerg.success) {
                    return { success: false, error: emerg.error };
                }
                extraParts = emerg.extraParts;
            }

            const combinedParts = [
                ...validParts.map((p) => ({ item_id: p.item_id, quantity: p.quantity })),
                ...extraParts,
            ];

            // Delete existing ticket parts
            await supabase.from("ticket_parts").delete().eq("ticket_id", input.id);

            if (combinedParts.length > 0) {
                const ticketParts = combinedParts.map((p) => ({
                    ticket_id: input.id,
                    item_id: p.item_id,
                    quantity: p.quantity,
                }));
                await supabase.from("ticket_parts").insert(ticketParts);
            }

            // Sync with ATK Request for sparepart tracking
            const { data: existingAtkReq } = await supabase
                .from("atk_requests")
                .select("id, status")
                .eq("ticket_id", input.id)
                .single();

            if (combinedParts.length > 0) {
                const { data: ticket } = await supabase
                    .from("tickets")
                    .select("created_by, requester_id, asset_id, unit_scope")
                    .eq("id", input.id)
                    .single();

                let assetLocationId: string | null = null;
                if (ticket?.asset_id) {
                    const { data: asset } = await supabase
                        .from("assets")
                        .select("location_id")
                        .eq("id", ticket.asset_id)
                        .single();
                    assetLocationId = asset?.location_id || null;
                }

                let reqId = existingAtkReq?.id;

                if (!reqId) {
                    const { data: newAtkReq } = await supabase
                        .from("atk_requests")
                        .insert({
                            requester_id: ticket?.requester_id || ticket?.created_by || user?.id,
                            ticket_id: input.id,
                            location_id: assetLocationId,
                            unit_scope: ticket?.unit_scope || "simrs",
                            notes: `From Ticket - Auto generated`,
                            status: "approved",
                            approved_by: user?.id,
                            approved_at: new Date().toISOString(),
                        })
                        .select("id")
                        .single();

                    reqId = newAtkReq?.id;
                }

                if (reqId) {
                    await supabase.from("atk_request_items").delete().eq("request_id", reqId);

                    const requestItems = combinedParts.map((p) => ({
                        request_id: reqId,
                        item_id: p.item_id,
                        quantity: p.quantity,
                        approved_quantity: p.quantity,
                    }));

                    await supabase.from("atk_request_items").insert(requestItems);
                }
            } else if (existingAtkReq) {
                await supabase.from("atk_request_items").delete().eq("request_id", existingAtkReq.id);
                await supabase.from("atk_requests").delete().eq("id", existingAtkReq.id);
            }
        }

        revalidatePath("/tickets");
        revalidatePath("/atk/items");
        revalidatePath("/atk/requests");
        revalidatePath("/atk/purchase");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function assignTicket(ticketId: string, assigneeId: string): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        // Get ticket details with location
        const { data: ticket } = await supabase
            .from("tickets")
            .select("title, category, priority, created_by, profiles:created_by(full_name), locations:location_id(name)")
            .eq("id", ticketId)
            .single();

        const { error } = await supabase
            .from("tickets")
            .update({
                assigned_to: assigneeId,
                status: "in_progress",
            })
            .eq("id", ticketId);

        if (error) {
            return { success: false, error: error.message };
        }

        // Send WhatsApp notification to assigned technician
        const { data: assignee } = await supabase
            .from("profiles")
            .select("full_name, whatsapp_phone")
            .eq("id", assigneeId)
            .single();

        if (assignee?.whatsapp_phone && ticket) {
            const { sendWhatsAppMessage, formatPhoneNumber } = await import("@/lib/fonnte/client");
            const creatorName = Array.isArray(ticket.profiles)
                ? ticket.profiles[0]?.full_name
                : (ticket.profiles as { full_name: string } | null)?.full_name || "User";
            const deptName = Array.isArray(ticket.locations)
                ? ticket.locations[0]?.name
                : (ticket.locations as { name: string } | null)?.name || "-";

            await sendWhatsAppMessage({
                target: formatPhoneNumber(assignee.whatsapp_phone),
                message: `🎫 *TICKET BARU UNTUK ANDA*

📋 *Judul:* ${ticket.title}
📂 *Kategori:* ${ticket.category}
⚡ *Prioritas:* ${ticket.priority?.toUpperCase()}
👤 *Pelapor:* ${creatorName}
🏢 *Departemen:* ${deptName}

Silakan login ke IT Helpdesk untuk detail lebih lanjut.`,
            });
        }

        revalidatePath("/tickets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function reassignTicket(ticketId: string, newAssigneeId: string): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        // Get ticket details with current assignee
        const { data: ticket } = await supabase
            .from("tickets")
            .select("title, category, priority, assigned_to, created_by, profiles:created_by(full_name)")
            .eq("id", ticketId)
            .single();

        if (!ticket) {
            return { success: false, error: "Tiket tidak ditemukan" };
        }

        const previousAssigneeId = ticket.assigned_to;

        // Update ticket with new assignee
        const { error } = await supabase
            .from("tickets")
            .update({ assigned_to: newAssigneeId })
            .eq("id", ticketId);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/tickets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Terjadi kesalahan pada sistem",
        };
    }
}

export async function completeTicket(input: CompleteTicketInput): Promise<ActionResult> {
    try {
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Sesi telah berakhir atau Anda belum login" };
        }

        const validParts = (input.parts || []).filter((p) => p.item_id && p.quantity > 0);
        const newEmergencyItems = (input.emergency_new_items || []).filter(
            (n) => n.name.trim() && n.quantity > 0
        );

        const emerg = await processEmergencyPartsForTicket({
            ticketId: input.id,
            performedByUserId: user.id,
            parts: validParts,
            emergencyNewItems: newEmergencyItems,
            notes: input.resolution_notes,
        });

        if (!emerg.success) {
            return { success: false, error: emerg.error };
        }

        const result = await completeTicketCore({
            ticketId: input.id,
            performedByUserId: user.id,
            resolutionNotes: input.resolution_notes,
            repairType: input.repair_type,
            category: input.category,
            assetId: input.asset_id,
            parts: [
                ...validParts.map((p) => ({ item_id: p.item_id, quantity: p.quantity })),
                ...emerg.extraParts,
            ],
        });

        if (!result.success) {
            return { success: false, error: result.error };
        }

        revalidatePath("/tickets");
        revalidatePath("/atk/items");
        revalidatePath("/atk/purchase");
        revalidatePath("/assets/maintenance");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}

export async function deleteTicket(id: string): Promise<ActionResult> {
    try {
        const supabase = createAdminClient();

        const { error } = await supabase
            .from("tickets")
            .delete()
            .eq("id", id);

        if (error) {
            return { success: false, error: error.message };
        }

        revalidatePath("/tickets");
        return { success: true };
    } catch (error) {
        return {
            success: false,
            error: error instanceof Error ? error.message : "Unknown error",
        };
    }
}
