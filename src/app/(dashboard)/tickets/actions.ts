"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { getTechnicianRolesForUnit, resolveEffectiveUnit, UnitScope } from "@/lib/unit-scope";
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
    parts?: { item_id: string; quantity: number }[];
};

type CompleteTicketInput = {
    id: string;
    resolution_notes?: string;
    repair_type?: string;
    category?: string;
    asset_id?: string;
    parts?: { item_id: string; quantity: number }[];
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

        // Sync parts used if provided
        if (input.parts !== undefined) {
            const authClient = await createClient();
            const { data: { user } } = await authClient.auth.getUser();

            // Delete existing ticket parts
            await supabase.from("ticket_parts").delete().eq("ticket_id", input.id);

            if (input.parts.length > 0) {
                const ticketParts = input.parts.map((p) => ({
                    ticket_id: input.id,
                    item_id: p.item_id,
                    quantity: p.quantity,
                }));
                await supabase.from("ticket_parts").insert(ticketParts);
            }

            // Sync with ATK Request for sparepart tracking
            // Check if there is an existing ATK Request linked to this ticket
            const { data: existingAtkReq } = await supabase
                .from("atk_requests")
                .select("id, status")
                .eq("ticket_id", input.id)
                .single();

            if (input.parts.length > 0) {
                // Get ticket detail for requester & asset location
                const { data: ticket } = await supabase
                    .from("tickets")
                    .select("created_by, requester_id, asset_id")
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
                    // Create new ATK request for this ticket
                    const { data: newAtkReq } = await supabase
                        .from("atk_requests")
                        .insert({
                            requester_id: ticket?.requester_id || ticket?.created_by || user?.id,
                            ticket_id: input.id,
                            location_id: assetLocationId,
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
                    // Update/Replace ATK request items
                    await supabase.from("atk_request_items").delete().eq("request_id", reqId);

                    const requestItems = input.parts.map((p) => ({
                        request_id: reqId,
                        item_id: p.item_id,
                        quantity: p.quantity,
                        approved_quantity: p.quantity,
                    }));

                    await supabase.from("atk_request_items").insert(requestItems);
                }
            } else if (existingAtkReq) {
                // If parts cleared to 0, delete ATK request & items
                await supabase.from("atk_request_items").delete().eq("request_id", existingAtkReq.id);
                await supabase.from("atk_requests").delete().eq("id", existingAtkReq.id);
            }
        }

        revalidatePath("/tickets");
        revalidatePath("/atk/items");
        revalidatePath("/atk/requests");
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
        const supabase = createAdminClient();
        const authClient = await createClient();
        const { data: { user } } = await authClient.auth.getUser();

        if (!user) {
            return { success: false, error: "Sesi telah berakhir atau Anda belum login" };
        }

        // Get ticket details
        const { data: ticket, error: ticketError } = await supabase
            .from("tickets")
            .select("asset_id, location_id, created_by, requester_id")
            .eq("id", input.id)
            .single();

        if (ticketError) {
            return { success: false, error: ticketError.message };
        }

        // 1. Update ticket status to resolved
        const ticketUpdateData: Record<string, any> = {
            status: "resolved",
            resolution_notes: input.resolution_notes,
            resolved_at: new Date().toISOString(),
            resolved_by: user.id,
        };
        if (input.category) {
            ticketUpdateData.category = input.category;
        }

        const { error: updateError } = await supabase
            .from("tickets")
            .update(ticketUpdateData)
            .eq("id", input.id);

        if (updateError) {
            return { success: false, error: updateError.message };
        }

        // 2. If parts were used, create ATK request with status approved
        if (input.parts && input.parts.length > 0) {
            // Insert ticket parts for record
            const ticketParts = input.parts.map(p => ({
                ticket_id: input.id,
                item_id: p.item_id,
                quantity: p.quantity,
            }));

            await supabase.from("ticket_parts").insert(ticketParts);

            // Get location from asset (either from ticket or from form input)
            const assetIdForLocation = ticket?.asset_id || input.asset_id;
            let assetLocationId: string | null = null;

            if (assetIdForLocation) {
                const { data: asset } = await supabase
                    .from("assets")
                    .select("location_id")
                    .eq("id", assetIdForLocation)
                    .single();
                assetLocationId = asset?.location_id || null;
            }

            // Create ATK request with approved status (auto-approve from ticket)
            const { data: atkRequest, error: atkError } = await supabase
                .from("atk_requests")
                .insert({
                    requester_id: ticket?.requester_id || ticket?.created_by || user.id,
                    ticket_id: input.id,
                    location_id: assetLocationId,
                    notes: `From Ticket - Auto generated`,
                    status: "approved",
                    approved_by: user.id,
                    approved_at: new Date().toISOString(),
                })
                .select("id")
                .single();

            if (atkError) {
                console.error("Failed to create ATK request:", atkError);
            }

            // Create ATK request items with approved quantity = requested quantity
            if (atkRequest) {
                const requestItems = input.parts.map(p => ({
                    request_id: atkRequest.id,
                    item_id: p.item_id,
                    quantity: p.quantity,
                    approved_quantity: p.quantity,
                }));

                await supabase.from("atk_request_items").insert(requestItems);
            }
        }

        // 3. If asset is linked (from ticket or form), create maintenance record
        const assetId = ticket?.asset_id || input.asset_id;
        if (assetId) {
            // Update ticket with asset_id if provided from form
            if (input.asset_id && !ticket?.asset_id) {
                await supabase
                    .from("tickets")
                    .update({ asset_id: input.asset_id })
                    .eq("id", input.id);
            }

            // Calculate total cost from parts
            let totalCost = 0;
            let partsDescription = "";

            if (input.parts && input.parts.length > 0) {
                // Get item prices
                const itemIds = input.parts.map(p => p.item_id);
                const { data: items } = await supabase
                    .from("atk_items")
                    .select("id, name, price")
                    .in("id", itemIds);

                const itemPriceMap = new Map(items?.map(i => [i.id, { price: i.price || 0, name: i.name }]) || []);

                const partDetails: string[] = [];
                input.parts.forEach(p => {
                    const item = itemPriceMap.get(p.item_id);
                    if (item) {
                        const partCost = item.price * p.quantity;
                        totalCost += partCost;
                        partDetails.push(`${item.name} x${p.quantity} = Rp${partCost.toLocaleString()}`);
                    }
                });
                partsDescription = `Parts used:\n${partDetails.join("\n")}`;
            }

            // Map repair_type to valid asset_maintenance type ('repair', 'upgrade', 'cleaning', 'inspection')
            const getMaintenanceType = (repairType?: string): "repair" | "upgrade" | "cleaning" | "inspection" => {
                if (!repairType) return "repair";
                const lower = repairType.toLowerCase();
                if (lower.includes("upgrade") || lower.includes("migration") || lower.includes("update") || lower.includes("patching")) return "upgrade";
                if (lower.includes("cleaning") || lower.includes("sanitization") || lower.includes("cleanup")) return "cleaning";
                if (lower.includes("inspection") || lower.includes("troubleshoot") || lower.includes("optimization")) return "inspection";
                return "repair";
            };

            await supabase.from("asset_maintenance").insert({
                asset_id: assetId,
                type: getMaintenanceType(input.repair_type),
                description: input.repair_type 
                    ? `[${input.repair_type}] ${input.resolution_notes || "Ticket resolved"}`
                    : `Ticket resolution: ${input.resolution_notes || "Completed"}`,
                notes: partsDescription,
                performed_by: user.id,
                performed_at: new Date().toISOString(),
                cost: totalCost,
            });
        }

        revalidatePath("/tickets");
        revalidatePath("/atk/items");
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
