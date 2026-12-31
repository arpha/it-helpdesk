import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
    parseFonnteWebhook,
    sendWhatsAppMessage,
    formatPhoneNumber,
    resolveGroupTarget,
} from "@/lib/fonnte/client";
import { resolveLocationFromTextWithAI } from "@/lib/locations/resolve-location-ai";
import { resolveSparepartsFromTextWithAI } from "@/lib/atk/resolve-spareparts-ai";
import { createEmergencyPurchaseForTicket } from "@/lib/atk/emergency-purchase";
import { completeTicketCore } from "@/lib/tickets/complete-ticket-core";
import type { UnitScope } from "@/lib/unit-scope";

/**
 * Converts the first 8 hex characters of a UUID into a deterministic 10-digit
 * numeric code so WhatsApp auto-links it like a phone number for 1-tap copying.
 */
function toNumericTicketCode(uuid: string): string {
    const hex8 = uuid.replace(/-/g, "").slice(0, 8);
    const num = Number.parseInt(hex8, 16);
    if (Number.isNaN(num)) return uuid.slice(0, 8).toUpperCase();
    return String(num).padStart(10, "0");
}

/**
 * Resolves either a 10-digit numeric ticket code or a hex UUID prefix
 * back to the lowercase UUID prefix used for database matching.
 */
function resolveTicketIdPrefix(rawInput: string): string {
    const cleaned = rawInput.trim();
    if (/^\d{10}$/.test(cleaned)) {
        const num = Number(cleaned);
        if (num >= 0 && num <= 0xffffffff) {
            return num.toString(16).padStart(8, "0").toLowerCase();
        }
    }
    return cleaned.toLowerCase();
}

// In-memory conversation state (use Redis in production for multi-instance)
const conversationState = new Map<string, {
    step: string;
    data: {
        category?: string;
        priority?: string;
        description?: string;
        // Borrowing fields
        borrowing_search?: string;
        borrowing_assets?: { id: string; name: string; asset_code: string; location: string }[];
        selected_asset_id?: string;
        borrowing_locations?: { id: string; name: string }[];
        selected_location_id?: string;
    };
    timestamp: number;
}>();

// Cleanup old conversations (5 minutes timeout)
function cleanupOldConversations() {
    const now = Date.now();
    for (const [phone, state] of conversationState) {
        if (now - state.timestamp > 5 * 60 * 1000) {
            conversationState.delete(phone);
        }
    }
}

// Helper to determine if technician WA notification should be sent based on Jakarta (WIB) local time
export function shouldSendTechnicianNotification(date: Date = new Date()): boolean {
    const formatter = new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        hour: "numeric",
        minute: "numeric",
        weekday: "short"
    });

    const parts = formatter.formatToParts(date);
    const partMap = new Map(parts.map(p => [p.type, p.value]));

    const weekday = partMap.get("weekday"); // "Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"
    const hour = parseInt(partMap.get("hour") || "0", 10);
    const minute = parseInt(partMap.get("minute") || "0", 10);

    const currentTimeInMinutes = hour * 60 + minute;

    // Minggu: 24 jam penuh
    if (weekday === "Min") {
        return true;
    }

    // Sabtu: 00.00-08.00 wib dan 13.00-23.59 wib
    if (weekday === "Sab") {
        const morningEnd = 8 * 60; // 08:00
        const afternoonStart = 13 * 60; // 13:00
        return currentTimeInMinutes < morningEnd || currentTimeInMinutes >= afternoonStart;
    }

    // Senin - Jumat: 00.00-08.00 wib dan 14.00-23.59 wib
    const morningEnd = 8 * 60; // 08:00
    const afternoonStart = 14 * 60; // 14:00
    return currentTimeInMinutes < morningEnd || currentTimeInMinutes >= afternoonStart;
}

const CATEGORIES = ["hardware", "software", "data", "network"];
const PRIORITIES = ["low", "medium", "high", "urgent"];

function getMainMenu(name: string) {
    return `Halo *${name}*! 👋

Selamat datang di IT Helpdesk.

Ketik angka untuk memilih:
*1.* 🎫 Buat Ticket Baru
*2.* 📋 Cek Status Ticket
*3.* 📦 Pinjam Asset
*4.* ❓ Bantuan`;
}

function getCategoryMenu() {
    return `📂 *Pilih Kategori Masalah:*

*1.* 💻 Hardware (PC, Laptop, Printer, dll)
*2.* 🖥️ Software (Aplikasi, Error, dll)
*3.* 💾 Data (Backup, Recovery, dll)
*4.* 🌐 Network (Internet, WiFi, dll)

Ketik angka 1-4:`;
}

function getPriorityMenu() {
    return `⚡ *Pilih Prioritas:*

*1.* 🟢 Low (Bisa ditunda)
*2.* 🟡 Medium (Perlu segera)
*3.* 🟠 High (Penting)
*4.* 🔴 Urgent (Sangat mendesak)

Ketik angka 1-4:`;
}

function getHelpMessage() {
    return `❓ *Bantuan IT Helpdesk*

*Cara Buat Ticket:*
1. Ketik *1* atau *ticket*
2. Pilih kategori (1-4)
3. Pilih prioritas (1-4)
4. Ketik deskripsi masalah

*Cara Pinjam Asset:*
1. Ketik *3* atau *pinjam*
2. Ketik nama asset yang dicari
3. Pilih asset dari hasil pencarian
4. Masukkan lokasi dan tujuan

*Commands:*
• *1* atau *ticket* - Buat ticket baru
• *2* atau *status* - Cek status ticket
• *3* atau *pinjam* - Pinjam asset
• *4* atau *help* - Tampilkan bantuan
• *batal* - Batalkan proses`;
}

export async function POST(request: NextRequest) {
    try {
        cleanupOldConversations();

        let body: any = {};
        const contentType = request.headers.get("content-type") || "";

        if (contentType.includes("application/json")) {
            body = await request.json();
        } else {
            // Support form data (x-www-form-urlencoded) sent by Fonnte
            const formData = await request.formData();
            formData.forEach((value, key) => {
                body[key] = value;
            });
        }

        console.log("Webhook received body:", JSON.stringify(body));

        const payload = parseFonnteWebhook(body);

        if (!payload) {
            console.log("Invalid payload, returning 400");
            return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
        }

        const { sender, message, member, name } = payload;
        const supabase = createAdminClient();

        // Detect if this is a group message or explicit tag
        const isGroupMessage = sender.includes("@g.us") || sender.includes("-") || !!member;
        const lowerMsg = message.toLowerCase();
        const hasHelpdeskTag = lowerMsg.includes("#halokangit");
        const hasIpsrsTag = lowerMsg.includes("#puntenipsrs");
        const hasCheckTag = lowerMsg.includes("#cektiket");
        const hasManggaTag = /(?:^|\s)#mangga(?:\s|$)/i.test(message);
        const hasSelesaiTag = /(?:^|\s)#(selesai|beres|done)(?:\s|$)/i.test(message);
        const hasAnyTag = hasHelpdeskTag || hasIpsrsTag || hasCheckTag || hasManggaTag || hasSelesaiTag;

        if (isGroupMessage || hasAnyTag) {
            // Ignore group messages without any recognized tag to prevent bot spam
            if (!hasAnyTag) {
                return NextResponse.json({ status: "ignored_no_tag" });
            }

            const senderPhone = member || sender;

            // ============================================
            // HANDLER: #cektiket [ID Tiket]
            // ============================================
            if (hasCheckTag) {
                const ticketIdMatch = message.match(/#cektiket\s+([a-zA-Z0-9\-]+)/i);

                if (!ticketIdMatch) {
                    const resolvedTarget = await resolveGroupTarget(sender, senderPhone);
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Format salah.\n\nGunakan format:\n*#cektiket [ID Tiket]*\n\nContoh:\n#cektiket 651EEEC1`
                    });
                    return NextResponse.json({ status: "check_ticket_invalid_format" });
                }

                const rawTicketIdInput = ticketIdMatch[1];
                const ticketIdInput = resolveTicketIdPrefix(rawTicketIdInput);
                console.log("Checking ticket status for:", rawTicketIdInput, "-> prefix:", ticketIdInput);

                // Search ticket by ID prefix (short ID)
                const { data: tickets, error: searchErr } = await supabase
                    .from("tickets")
                    .select("id, title, description, category, priority, status, created_at, assigned_to, resolved_at, resolution_notes")
                    .order("created_at", { ascending: false })
                    .limit(50);

                if (searchErr || !tickets) {
                    console.error("Error searching tickets:", searchErr);
                    const resolvedTarget = await resolveGroupTarget(sender, senderPhone);
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: "❌ Terjadi kesalahan saat mencari tiket. Silakan coba lagi."
                    });
                    return NextResponse.json({ status: "check_ticket_error" });
                }

                // Find ticket matching the short ID prefix
                const matchedTicket = tickets.find(t =>
                    t.id.toLowerCase().startsWith(ticketIdInput)
                );

                const resolvedTarget = await resolveGroupTarget(sender, senderPhone);

                if (!matchedTicket) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Tiket dengan ID *${ticketIdInput.toUpperCase()}* tidak ditemukan.\n\nPastikan ID tiket sudah benar.`
                    });
                    return NextResponse.json({ status: "ticket_not_found" });
                }

                // Map status to emoji and label
                const statusMap: Record<string, string> = {
                    open: "🟡 Open (Menunggu)",
                    in_progress: "🔵 In Progress (Dikerjakan)",
                    resolved: "🟢 Resolved (Selesai)",
                    closed: "⚫ Closed (Ditutup)",
                    draft: "⚪ Draft"
                };

                const priorityMap: Record<string, string> = {
                    low: "🟢 Low",
                    medium: "🟡 Medium",
                    high: "🟠 High",
                    urgent: "🔴 Urgent"
                };

                const ticketStatus = statusMap[matchedTicket.status] || matchedTicket.status;
                const ticketPriority = priorityMap[matchedTicket.priority] || matchedTicket.priority;
                const createdDate = new Date(matchedTicket.created_at).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    day: "2-digit", month: "short", year: "numeric",
                    hour: "2-digit", minute: "2-digit"
                });

                let statusMessage = `📋 *STATUS TIKET*

🆔 *ID Tiket:*
${toNumericTicketCode(matchedTicket.id)}

📌 *Judul:* ${matchedTicket.title}
📊 *Status:* ${ticketStatus}
⚡ *Prioritas:* ${ticketPriority}
📂 *Kategori:* ${matchedTicket.category}
📅 *Dibuat:* ${createdDate}`;

                if (matchedTicket.status === "resolved" && matchedTicket.resolution_notes) {
                    statusMessage += `\n\n✅ *Catatan Penyelesaian:*\n${matchedTicket.resolution_notes}`;
                }

                if (matchedTicket.resolved_at) {
                    const resolvedDate = new Date(matchedTicket.resolved_at).toLocaleString("id-ID", {
                        timeZone: "Asia/Jakarta",
                        day: "2-digit", month: "short", year: "numeric",
                        hour: "2-digit", minute: "2-digit"
                    });
                    statusMessage += `\n📅 *Diselesaikan:* ${resolvedDate}`;
                }

                await sendWhatsAppMessage({
                    target: resolvedTarget,
                    message: statusMessage
                });

                return NextResponse.json({ status: "ticket_status_sent" });
            }

            // ============================================
            // HANDLER: #mangga [ID Tiket opsional] (Ambil / Alihkan Tugas ke Teknisi)
            // ============================================
            if (hasManggaTag) {
                const resolvedTarget = await resolveGroupTarget(sender, senderPhone);
                const formattedSender = formatPhoneNumber(senderPhone);
                const last9Digits = formattedSender.slice(-9);

                const { data: techProfile } = await supabase
                    .from("profiles")
                    .select("id, full_name, role, is_active")
                    .ilike("whatsapp_phone", `%${last9Digits}`)
                    .in("role", ["admin", "staff_it", "manager_it", "staff_ipsrs", "manager_ipsrs"])
                    .neq("is_active", false)
                    .limit(1)
                    .single();

                if (!techProfile) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Maaf, nomor WA Anda (*+${formattedSender}*) belum terdaftar sebagai Teknisi IT / IPSRS aktif.`,
                    });
                    return NextResponse.json({ status: "mangga_unauthorized" });
                }

                const allowedUnits =
                    techProfile.role === "staff_ipsrs" || techProfile.role === "manager_ipsrs"
                        ? ["ipsrs"]
                        : techProfile.role === "staff_it" || techProfile.role === "manager_it"
                          ? ["simrs"]
                          : ["simrs", "ipsrs"];

                const cmdMatch = message.match(/#mangga\s+([a-zA-Z0-9-]{6,36})/i);
                const explicitIdLower = cmdMatch?.[1] ? resolveTicketIdPrefix(cmdMatch[1]) : null;

                let ticketQuery = supabase
                    .from("tickets")
                    .select("id, title, status, unit_scope, assigned_to, created_at, assignee:profiles!tickets_assigned_to_fkey(full_name)")
                    .in("unit_scope", allowedUnits)
                    .order("created_at", { ascending: false })
                    .limit(80);

                if (!explicitIdLower) {
                    ticketQuery = ticketQuery.in("status", ["open", "in_progress"]);
                }

                const { data: candidateTickets, error: ticketQueryErr } = await ticketQuery;
                if (ticketQueryErr || !candidateTickets) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: "❌ Gagal mengambil data tiket. Silakan coba lagi.",
                    });
                    return NextResponse.json({ status: "mangga_query_error" });
                }

                const targetTicket = explicitIdLower
                    ? candidateTickets.find((t) => t.id.toLowerCase().startsWith(explicitIdLower)) || null
                    : candidateTickets[0] || null;

                if (!targetTicket) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: explicitIdLower
                            ? `❌ Tiket dengan ID *${explicitIdLower.toUpperCase()}* tidak ditemukan pada unit Anda.`
                            : "✅ Tidak ada tiket aktif yang menunggu/diproses saat ini.",
                    });
                    return NextResponse.json({ status: "mangga_ticket_not_found" });
                }

                const numericId = toNumericTicketCode(targetTicket.id);
                const techName = techProfile.full_name || "Teknisi";
                const prevAssignee = (
                    targetTicket.assignee as unknown as { full_name?: string } | null
                )?.full_name;

                const { error: updErr } = await supabase
                    .from("tickets")
                    .update({
                        assigned_to: techProfile.id,
                        status: "in_progress",
                        updated_at: new Date().toISOString(),
                    })
                    .eq("id", targetTicket.id);

                if (updErr) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Gagal mengalihkan tiket *${numericId}*: ${updErr.message}`,
                    });
                    return NextResponse.json({ status: "mangga_update_error" });
                }

                await sendWhatsAppMessage({
                    target: resolvedTarget,
                    message: `🙋 *TIKET DIALIHKAN KE ${techName.toUpperCase()}*\n\n🆔 *ID Tiket:*\n${numericId}\n\n📋 *Tiket:* ${targetTicket.title}${prevAssignee && prevAssignee !== techName ? `\n🔄 *Sebelumnya:* ${prevAssignee}` : ""}\n📊 *Status:* Diproses (In Progress)\n\nSelesaikan tiket:\n#selesai ${numericId}`,
                });

                return NextResponse.json({ status: "ticket_reassigned_via_mangga", ticketId: targetTicket.id });
            }

            // ============================================
            // HANDLER: #selesai [ID Tiket opsional] [catatan opsional]
            // ============================================
            if (hasSelesaiTag) {
                const resolvedTarget = await resolveGroupTarget(sender, senderPhone);
                const formattedSender = formatPhoneNumber(senderPhone);
                const last9Digits = formattedSender.slice(-9);

                const { data: techProfile } = await supabase
                    .from("profiles")
                    .select("id, full_name, role, is_active")
                    .ilike("whatsapp_phone", `%${last9Digits}`)
                    .in("role", ["admin", "staff_it", "manager_it", "staff_ipsrs", "manager_ipsrs"])
                    .neq("is_active", false)
                    .limit(1)
                    .single();

                if (!techProfile) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Maaf, nomor WA Anda (*+${formattedSender}*) belum terdaftar sebagai Teknisi IT / IPSRS aktif.`,
                    });
                    return NextResponse.json({ status: "selesai_unauthorized" });
                }

                const allowedUnits =
                    techProfile.role === "staff_ipsrs" || techProfile.role === "manager_ipsrs"
                        ? ["ipsrs"]
                        : techProfile.role === "staff_it" || techProfile.role === "manager_it"
                          ? ["simrs"]
                          : ["simrs", "ipsrs"];

                // Extract optional ID (6-36 hex/numeric/UUID chars) and optional resolution notes
                const afterCmd = message.replace(/^[\s\S]*?#(selesai|beres|done)\b/i, "").trim();
                const idAndNotesMatch = afterCmd.match(/^([0-9a-f]{6,36}(?:-[0-9a-f-]{1,36})?)(?:\s+([\s\S]+))?$/i);
                const explicitIdLower = idAndNotesMatch?.[1] ? resolveTicketIdPrefix(idAndNotesMatch[1]) : null;
                const parsedNotes = (explicitIdLower ? idAndNotesMatch?.[2] : afterCmd)?.trim() || "";

                let ticketQuery = supabase
                    .from("tickets")
                    .select("id, title, status, unit_scope, assigned_to, created_at")
                    .in("unit_scope", allowedUnits)
                    .order("created_at", { ascending: false })
                    .limit(80);

                if (!explicitIdLower) {
                    ticketQuery = ticketQuery.in("status", ["open", "in_progress"]);
                }

                const { data: candidateTickets, error: ticketQueryErr } = await ticketQuery;
                if (ticketQueryErr || !candidateTickets) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: "❌ Gagal mengambil data tiket. Silakan coba lagi.",
                    });
                    return NextResponse.json({ status: "selesai_query_error" });
                }

                let targetTicket = null;
                if (explicitIdLower) {
                    targetTicket = candidateTickets.find((t) => t.id.toLowerCase().startsWith(explicitIdLower)) || null;
                } else {
                    // Prefer active ticket assigned to this technician, otherwise latest active ticket in unit
                    targetTicket =
                        candidateTickets.find((t) => t.assigned_to === techProfile.id) ||
                        candidateTickets[0] ||
                        null;
                }

                if (!targetTicket) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: explicitIdLower
                            ? `❌ Tiket dengan ID *${explicitIdLower.toUpperCase()}* tidak ditemukan pada unit Anda.`
                            : "✅ Tidak ada tiket aktif yang bisa diselesaikan saat ini.",
                    });
                    return NextResponse.json({ status: "selesai_ticket_not_found" });
                }

                const numericId = toNumericTicketCode(targetTicket.id);
                if (targetTicket.status === "resolved" || targetTicket.status === "closed") {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `ℹ️ Tiket *${numericId}* (${targetTicket.title}) sudah berstatus *Selesai*.`,
                    });
                    return NextResponse.json({ status: "selesai_already_resolved", ticketId: targetTicket.id });
                }

                const techName = techProfile.full_name || "Teknisi";
                const resolutionNotes = parsedNotes
                    ? `${parsedNotes} (Diselesaikan via WA oleh ${techName})`
                    : `Diselesaikan melalui WhatsApp oleh ${techName}`;

                // Extract & match spareparts from technician notes via AI
                const ticketUnit = (targetTicket.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;
                const sparepartRes = parsedNotes
                    ? await resolveSparepartsFromTextWithAI({
                          notesText: parsedNotes,
                          unitScope: ticketUnit,
                      })
                    : {
                          matchedParts: [],
                          unmatchedItems: [],
                          unmatchedNames: [],
                          isEmergencyMentioned: false,
                      };

                const { matchedParts, unmatchedItems, unmatchedNames, isEmergencyMentioned } =
                    sparepartRes;
                const hasShortfall = matchedParts.some((p) => p.lowStockWarning);

                // Scenario A Mode 1: Auto-log emergency purchase if #dadakan / price mentioned and stock is short or item is new
                let emergencyPurchasedLines: Awaited<
                    ReturnType<typeof createEmergencyPurchaseForTicket>
                >["purchasedLines"] = [];
                const extraPartsFromNewItems: { item_id: string; quantity: number }[] = [];

                if (isEmergencyMentioned && (hasShortfall || unmatchedItems.length > 0)) {
                    const emergencyRes = await createEmergencyPurchaseForTicket({
                        ticketId: targetTicket.id,
                        ticketShortCode: numericId,
                        unitScope: ticketUnit,
                        performedByUserId: techProfile.id,
                        matchedParts,
                        unmatchedItems,
                        notes: parsedNotes,
                    });
                    if (emergencyRes.success) {
                        emergencyPurchasedLines = emergencyRes.purchasedLines;
                        extraPartsFromNewItems.push(...emergencyRes.createdItemIds);
                    }
                }

                const allPartsForTicket = [
                    ...matchedParts.map((p) => ({
                        item_id: p.item_id,
                        quantity: p.quantity,
                    })),
                    ...extraPartsFromNewItems,
                ];

                const completionResult = await completeTicketCore({
                    ticketId: targetTicket.id,
                    performedByUserId: techProfile.id,
                    resolutionNotes,
                    parts: allPartsForTicket,
                    assignIfUnassigned: true,
                });

                if (!completionResult.success) {
                    await sendWhatsAppMessage({
                        target: resolvedTarget,
                        message: `❌ Gagal menyelesaikan tiket *${numericId}*: ${completionResult.error}`,
                    });
                    return NextResponse.json({ status: "selesai_update_error" });
                }

                let partsSection = "";
                if (matchedParts.length > 0 || extraPartsFromNewItems.length > 0) {
                    const lines = [
                        ...matchedParts.map((p) => {
                            const warn =
                                p.lowStockWarning && emergencyPurchasedLines.length === 0
                                    ? ` ⚠️ (Stok sistem: ${p.stockQuantity})`
                                    : "";
                            return `• ${p.name} × ${p.quantity} ${p.unit}${warn}`;
                        }),
                        ...emergencyPurchasedLines
                            .filter((e) => e.isNewItem)
                            .map((e) => `• ${e.name} × ${e.purchasedQty} ${e.unit} (Item Baru)`),
                    ];
                    partsSection += `\n\n🧰 *Sparepart Terpakai (Tercatat):*\n${lines.join("\n")}`;
                }

                if (emergencyPurchasedLines.length > 0) {
                    const totalEmerg = emergencyPurchasedLines.reduce((s, l) => s + l.subtotal, 0);
                    const emergLines = emergencyPurchasedLines.map((l) => {
                        const priceText =
                            l.unitPrice > 0 ? ` — Rp${l.subtotal.toLocaleString("id-ID")}` : "";
                        return `• ${l.name} × ${l.purchasedQty} ${l.unit}${priceText}`;
                    });
                    partsSection += `\n\n🛒 *Pembelian Dadakan Tercatat:*\n${emergLines.join("\n")}${
                        totalEmerg > 0 ? `\n💰 Total: Rp${totalEmerg.toLocaleString("id-ID")}` : ""
                    }`;
                } else if (unmatchedNames.length > 0) {
                    partsSection += `\n\n⚠️ *Belum ditemukan di gudang (cek manual):*\n${unmatchedNames.map((n) => `• ${n}`).join("\n")}`;
                }

                await sendWhatsAppMessage({
                    target: resolvedTarget,
                    message: `✅ *TIKET SELESAI DITANGANI*\n\n🆔 *ID Tiket:*\n${numericId}\n\n📋 *Tiket:* ${targetTicket.title}\n👷 *Teknisi:* ${techName}\n📝 *Catatan:* ${resolutionNotes}\n📊 *Status:* Selesai (Resolved)${partsSection}`,
                });

                return NextResponse.json({
                    status: "ticket_resolved_via_wa",
                    ticketId: targetTicket.id,
                    partsCount: allPartsForTicket.length,
                    emergencyPurchasedCount: emergencyPurchasedLines.length,
                });
            }

            // ============================================
            // HANDLER: #halokangit (SIMRS) / #puntenIPSRS (IPSRS)
            // ============================================
            const targetUnit = hasIpsrsTag ? "ipsrs" : "simrs";
            const unitDisplayName = hasIpsrsTag ? "IPSRS" : "IT Helpdesk";
            const techRoleFilter = hasIpsrsTag
                ? ["staff_ipsrs", "manager_ipsrs"]
                : ["staff_it", "admin"];

            // 1. Parse ticket info from the message
            const nameMatch = message.match(/Nama\s*:\s*(.+)/i);
            const unitMatch = message.match(/Unit\s*:\s*(.+)/i);
            const kendalaMatch = message.match(/Kendala\s*:\s*(.+)/i);

            const reporterName = nameMatch ? nameMatch[1].trim() : (name || "User WA");
            const unitName = unitMatch ? unitMatch[1].trim() : "-";
            const aduanText = kendalaMatch
                ? kendalaMatch[1].trim()
                : message
                    .replace(/#halokangit/gi, "")
                    .replace(/#puntenipsrs/gi, "")
                    .replace(/#ithelpdesk/gi, "")
                    .trim();

            // 2. Find profile by sender's phone
            let creatorProfile = null;
            const normalizedSenderPhone = formatPhoneNumber(senderPhone);
            const last9Digits = normalizedSenderPhone.slice(-9);

            const { data: matchedProfile } = await supabase
                .from("profiles")
                .select("id, full_name, is_active")
                .ilike("whatsapp_phone", `%${last9Digits}`)
                .single();

            if (matchedProfile && matchedProfile.is_active !== false) {
                creatorProfile = matchedProfile;
            }

            // Fallback to first Admin profile if sender is unregistered
            if (!creatorProfile) {
                const { data: adminProfiles } = await supabase
                    .from("profiles")
                    .select("id")
                    .eq("role", "admin")
                    .limit(1);

                if (adminProfiles && adminProfiles.length > 0) {
                    creatorProfile = adminProfiles[0];
                }
            }

            if (!creatorProfile) {
                console.error("No admin profile found for fallback creation");
                return NextResponse.json({ error: "No fallback admin profile available" }, { status: 500 });
            }

            const formattedPhone = formatPhoneNumber(senderPhone);
            const displaySenderPhone = formattedPhone.startsWith("+") ? formattedPhone : `+${formattedPhone}`;

            // 3. Resolve location from unitName / aduanText (with AI translation fallback)
            const resolvedLocation = await resolveLocationFromTextWithAI({
                unitText: unitName,
                messageText: aduanText,
            });
            const displayUnit =
                resolvedLocation && unitName !== "-" && resolvedLocation.name.toLowerCase() !== unitName.toLowerCase()
                    ? `${unitName} (${resolvedLocation.name})`
                    : resolvedLocation?.name || unitName;

            // 4. Create ticket in database
            const cleanTitle = `[WA] ${aduanText.slice(0, 50)}${aduanText.length > 50 ? '...' : ''}`;
            const fullDescription = `Aduan via WhatsApp Group\nPelapor: ${reporterName}\nUnit: ${displayUnit}\nPengirim (WA): ${displaySenderPhone}\n\nDetail Masalah:\n${aduanText}`;

            const defaultCategory = hasIpsrsTag ? "sarana_lain" : "hardware";

            // Tiket dari WA dibuat dengan status "open" (Tiket Masuk) dan teknisi kosong
            const { data: newTicket, error: insertErr } = await supabase
                .from("tickets")
                .insert({
                    title: cleanTitle,
                    description: fullDescription,
                    category: defaultCategory,
                    priority: "medium",
                    status: "open",
                    unit_scope: targetUnit,
                    created_by: creatorProfile.id,
                    assigned_to: null,
                    location_id: resolvedLocation?.id || null
                })
                .select("id")
                .single();

            if (insertErr || !newTicket) {
                console.error("Failed to insert WA ticket:", insertErr);
                return NextResponse.json({ error: "Database error" }, { status: 500 });
            }

            const numericTicketId = toNumericTicketCode(newTicket.id);

            // 5. Send response message to WhatsApp Group
            const replyMessage = `🎫 *TIKET ${unitDisplayName.toUpperCase()} BERHASIL DIBUAT!*

🆔 *ID Tiket:*
${numericTicketId}

👤 *Pelapor:* ${reporterName}
🏢 *Unit:* ${displayUnit}
📝 *Kendala:* ${aduanText}

Aduan Anda telah terdaftar di ${unitDisplayName} (Menunggu penanganan teknisi).

Ambil alih: #mangga ${numericTicketId}
Selesai: #selesai ${numericTicketId}`;

            // 4. Send response message to WhatsApp Group (Instant & Fast)
            const resolvedTarget = await resolveGroupTarget(sender, senderPhone);
            console.log("Sending WA reply to target:", resolvedTarget);

            const sendResult = await sendWhatsAppMessage({
                target: resolvedTarget,
                message: replyMessage
            });

            return NextResponse.json({ status: "group_ticket_created", ticketId: newTicket.id, sendResult });
        }

        const normalizedPhone = formatPhoneNumber(sender);
        console.log("Sender:", sender, "Normalized:", normalizedPhone);

        // Try multiple phone formats for matching
        const phoneVariants = [
            normalizedPhone,
            normalizedPhone.replace(/^62/, "0"),
            normalizedPhone.replace(/^62/, ""),
            sender,
        ];

        // Find user by WhatsApp phone
        let profile = null;
        for (const phone of phoneVariants) {
            console.log("Trying phone variant:", phone);
            const { data, error } = await supabase
                .from("profiles")
                .select("id, full_name, is_active")
                .eq("whatsapp_phone", phone)
                .single();

            console.log("Query result:", { data, error: error?.message });

            if (data) {
                profile = data;
                console.log("Profile found:", profile);
                break;
            }
        }

        // Fallback: partial match
        if (!profile) {
            const last9Digits = normalizedPhone.slice(-9);
            console.log("Fallback: searching with last 9 digits:", last9Digits);
            const { data, error } = await supabase
                .from("profiles")
                .select("id, full_name, whatsapp_phone, is_active")
                .ilike("whatsapp_phone", `%${last9Digits}`)
                .single();

            console.log("Fallback result:", { data, error: error?.message });
            if (data) profile = data;
        }

        if (!profile) {
            console.log(`Unregistered WA number (${normalizedPhone}), ignoring message without reply.`);
            return NextResponse.json({ status: "unregistered_ignored" });
        }

        // Check if user is active
        if (profile.is_active === false) {
            console.log(`Inactive WA user (${normalizedPhone}), ignoring message without reply.`);
            return NextResponse.json({ status: "inactive_user_ignored" });
        }

        const lowerMessage = message.toLowerCase().trim();
        const state = conversationState.get(normalizedPhone);

        // Handle cancel command
        if (lowerMessage === "batal" || lowerMessage === "cancel") {
            conversationState.delete(normalizedPhone);
            await sendWhatsAppMessage({
                target: normalizedPhone,
                message: "❌ Proses dibatalkan.\n\n" + getMainMenu(profile.full_name),
            });
            return NextResponse.json({ status: "cancelled" });
        }

        // Handle conversation state
        if (state) {
            return await handleConversation(supabase, normalizedPhone, profile, lowerMessage, state);
        }

        // Main menu commands
        if (lowerMessage === "1" || lowerMessage === "ticket" || lowerMessage === "/ticket") {
            conversationState.set(normalizedPhone, {
                step: "select_category",
                data: {},
                timestamp: Date.now(),
            });
            await sendWhatsAppMessage({
                target: normalizedPhone,
                message: getCategoryMenu(),
            });
            return NextResponse.json({ status: "category_menu" });
        }

        if (lowerMessage === "2" || lowerMessage === "status" || lowerMessage === "/status") {
            const { data: tickets } = await supabase
                .from("tickets")
                .select("id, title, status, priority, created_at")
                .eq("created_by", profile.id)
                .order("created_at", { ascending: false })
                .limit(5);

            if (tickets && tickets.length > 0) {
                const statusEmojis: Record<string, string> = {
                    open: "🟡",
                    in_progress: "🔵",
                    resolved: "✅",
                    closed: "⚫",
                };
                const ticketList = tickets
                    .map(t => {
                        const emoji = statusEmojis[t.status] || "⏳";
                        const date = new Date(t.created_at).toLocaleDateString("id-ID");
                        return `${emoji} *${t.title}*\n   Status: ${t.status} | ${date}`;
                    })
                    .join("\n\n");

                await sendWhatsAppMessage({
                    target: normalizedPhone,
                    message: `📋 *Ticket Anda (5 Terakhir):*\n\n${ticketList}`,
                });
            } else {
                await sendWhatsAppMessage({
                    target: normalizedPhone,
                    message: "📋 Anda belum memiliki ticket.\n\nKetik *1* untuk buat ticket baru.",
                });
            }
            return NextResponse.json({ status: "status_sent" });
        }

        // PINJAM command - Asset Borrowing
        if (lowerMessage === "3" || lowerMessage === "pinjam" || lowerMessage === "/pinjam") {
            conversationState.set(normalizedPhone, {
                step: "borrowing_search",
                data: {},
                timestamp: Date.now(),
            });
            await sendWhatsAppMessage({
                target: normalizedPhone,
                message: `📦 *Pinjam Asset*

Ketik nama/jenis asset yang ingin Anda pinjam.
Contoh: laptop, printer, proyektor

Ketik *batal* untuk batalkan.`,
            });
            return NextResponse.json({ status: "borrowing_search_prompt" });
        }

        if (lowerMessage === "4" || lowerMessage === "help" || lowerMessage === "/help") {
            await sendWhatsAppMessage({
                target: normalizedPhone,
                message: getHelpMessage(),
            });
            return NextResponse.json({ status: "help_sent" });
        }

        // Default: show main menu
        await sendWhatsAppMessage({
            target: normalizedPhone,
            message: getMainMenu(profile.full_name),
        });

        return NextResponse.json({ status: "menu_sent" });
    } catch (error) {
        console.error("Webhook error:", error);
        return NextResponse.json(
            { error: "Internal server error" },
            { status: 500 }
        );
    }
}

async function handleConversation(
    supabase: ReturnType<typeof createAdminClient>,
    phone: string,
    profile: { id: string; full_name: string },
    message: string,
    state: {
        step: string;
        data: {
            category?: string;
            priority?: string;
            description?: string;
            borrowing_search?: string;
            borrowing_assets?: { id: string; name: string; asset_code: string; location: string }[];
            selected_asset_id?: string;
            borrowing_locations?: { id: string; name: string }[];
            selected_location_id?: string;
        };
        timestamp: number
    }
) {
    const { step, data } = state;

    // Step 1: Select category
    if (step === "select_category") {
        const categoryIndex = parseInt(message) - 1;
        if (categoryIndex >= 0 && categoryIndex < CATEGORIES.length) {
            data.category = CATEGORIES[categoryIndex];
            conversationState.set(phone, { step: "select_priority", data, timestamp: Date.now() });
            await sendWhatsAppMessage({
                target: phone,
                message: `✅ Kategori: *${data.category.toUpperCase()}*\n\n` + getPriorityMenu(),
            });
            return NextResponse.json({ status: "priority_menu" });
        } else {
            await sendWhatsAppMessage({
                target: phone,
                message: "❌ Pilihan tidak valid. Ketik angka 1-4.\n\n" + getCategoryMenu(),
            });
            return NextResponse.json({ status: "invalid_category" });
        }
    }

    // Step 2: Select priority
    if (step === "select_priority") {
        const priorityIndex = parseInt(message) - 1;
        if (priorityIndex >= 0 && priorityIndex < PRIORITIES.length) {
            data.priority = PRIORITIES[priorityIndex];
            conversationState.set(phone, { step: "enter_description", data, timestamp: Date.now() });
            await sendWhatsAppMessage({
                target: phone,
                message: `✅ Prioritas: *${data.priority.toUpperCase()}*

📝 *Ketik deskripsi masalah Anda:*

(Jelaskan secara singkat masalah yang dialami)`,
            });
            return NextResponse.json({ status: "description_prompt" });
        } else {
            await sendWhatsAppMessage({
                target: phone,
                message: "❌ Pilihan tidak valid. Ketik angka 1-4.\n\n" + getPriorityMenu(),
            });
            return NextResponse.json({ status: "invalid_priority" });
        }
    }

    // Step 3: Enter description & create ticket
    if (step === "enter_description") {
        data.description = message;

        // Resolve location from description via AI if mentioned
        const resolvedBotLocation = await resolveLocationFromTextWithAI({
            unitText: "",
            messageText: data.description || "",
        });

        // Create ticket in database with status "open" and empty technician
        const { data: ticket, error } = await supabase
            .from("tickets")
            .insert({
                title: `[WA] ${data.description?.slice(0, 50)}...`,
                description: data.description,
                category: data.category,
                priority: data.priority,
                status: "open",
                created_by: profile.id,
                assigned_to: null,
                location_id: resolvedBotLocation?.id || null,
            })
            .select("id, title, category, priority")
            .single();

        conversationState.delete(phone);

        if (error || !ticket) {
            await sendWhatsAppMessage({
                target: phone,
                message: "❌ Gagal membuat ticket. Silakan coba lagi.\n\nKetik *1* untuk mencoba lagi.",
            });
            return NextResponse.json({ status: "error", error: error?.message });
        }

        const ticketId = toNumericTicketCode(ticket.id);

        await sendWhatsAppMessage({
            target: phone,
            message: `✅ *TICKET BERHASIL DIBUAT!*

🆔 *ID Tiket:*
${ticketId}

📂 *Kategori:* ${data.category}
⚡ *Prioritas:* ${data.priority}
📝 *Deskripsi:* ${data.description}

Tim IT akan segera merespon ticket Anda.
Ketik *2* untuk cek status ticket.`,
        });

        return NextResponse.json({ status: "ticket_created", ticketId: ticket.id });
    }

    // Borrowing Step 1: Search for assets
    if (step === "borrowing_search") {
        data.borrowing_search = message;

        // Get assets with active borrowings
        const { data: activeBorrowings } = await supabase
            .from("asset_borrowings")
            .select("asset_id")
            .in("status", ["pending", "approved", "borrowed"]);

        const borrowedAssetIds = activeBorrowings?.map(b => b.asset_id) || [];

        // Search for borrowable assets matching the keyword, excluding borrowed ones
        let assetQuery = supabase
            .from("assets")
            .select("id, name, asset_code, locations(name)")
            .eq("is_borrowable", true)
            .eq("status", "active")
            .ilike("name", `%${message}%`)
            .limit(5);

        if (borrowedAssetIds.length > 0) {
            assetQuery = assetQuery.not("id", "in", `(${borrowedAssetIds.join(",")})`);
        }

        const { data: assets } = await assetQuery;

        if (!assets || assets.length === 0) {
            await sendWhatsAppMessage({
                target: phone,
                message: `❌ Asset "${message}" tidak ditemukan atau tidak tersedia untuk dipinjam.

Coba kata kunci lain atau ketik *batal* untuk kembali.`,
            });
            return NextResponse.json({ status: "no_assets_found" });
        }

        // Store assets in state
        data.borrowing_assets = assets.map(a => ({
            id: a.id,
            name: a.name,
            asset_code: a.asset_code,
            location: (a.locations as unknown as { name: string })?.name || "-"
        }));

        conversationState.set(phone, { step: "borrowing_select", data, timestamp: Date.now() });

        const assetList = assets
            .map((a, i) => {
                const loc = (a.locations as unknown as { name: string })?.name || "-";
                return `*${i + 1}.* ${a.name}\n    📍 ${loc} | 📋 ${a.asset_code}`;
            })
            .join("\n\n");

        await sendWhatsAppMessage({
            target: phone,
            message: `📦 *Asset Tersedia:*

${assetList}

Ketik angka (1-${assets.length}) untuk memilih asset.`,
        });

        return NextResponse.json({ status: "borrowing_assets_listed" });
    }

    // Borrowing Step 2: Select asset, then ask for purpose
    if (step === "borrowing_select") {
        const index = parseInt(message) - 1;
        const assets = data.borrowing_assets || [];

        if (index < 0 || index >= assets.length) {
            await sendWhatsAppMessage({
                target: phone,
                message: `❌ Pilihan tidak valid. Ketik angka 1-${assets.length}.`,
            });
            return NextResponse.json({ status: "invalid_asset_selection" });
        }

        const selectedAsset = assets[index];
        data.selected_asset_id = selectedAsset.id;
        conversationState.set(phone, { step: "borrowing_confirm", data, timestamp: Date.now() });

        await sendWhatsAppMessage({
            target: phone,
            message: `✅ Asset dipilih: *${selectedAsset.name}*

📍 Lokasi saat ini: ${selectedAsset.location}

📝 *Ketik tujuan/alasan peminjaman:*`,
        });

        return NextResponse.json({ status: "borrowing_purpose_prompt" });
    }

    // Borrowing Step 3: Enter purpose and create request
    if (step === "borrowing_confirm") {
        const purpose = message.trim();

        if (!purpose) {
            await sendWhatsAppMessage({
                target: phone,
                message: `❌ Tujuan peminjaman tidak boleh kosong.

Ketik tujuan/alasan peminjaman:`,
            });
            return NextResponse.json({ status: "empty_purpose" });
        }

        const assetId = data.selected_asset_id;
        const selectedAsset = data.borrowing_assets?.find(a => a.id === assetId);

        // Get asset's original location
        const { data: asset } = await supabase
            .from("assets")
            .select("location_id, is_borrowable")
            .eq("id", assetId)
            .single();

        if (!asset || !asset.is_borrowable) {
            conversationState.delete(phone);
            await sendWhatsAppMessage({
                target: phone,
                message: `❌ Asset tidak tersedia untuk dipinjam.

Ketik *3* untuk cari asset lain.`,
            });
            return NextResponse.json({ status: "asset_unavailable" });
        }

        // Create borrowing request (no location needed)
        const { data: borrowing, error } = await supabase
            .from("asset_borrowings")
            .insert({
                asset_id: assetId,
                borrower_user_id: profile.id,
                original_location_id: asset.location_id,
                borrow_date: new Date().toISOString(),
                purpose: purpose,
                status: "pending",
                created_by: profile.id,
            })
            .select("id")
            .single();

        conversationState.delete(phone);

        if (error || !borrowing) {
            await sendWhatsAppMessage({
                target: phone,
                message: `❌ Gagal membuat request peminjaman.

Silakan coba lagi atau hubungi Admin IT.`,
            });
            return NextResponse.json({ status: "borrowing_error", error: error?.message });
        }

        await sendWhatsAppMessage({
            target: phone,
            message: `✅ *REQUEST PEMINJAMAN BERHASIL!*

📦 *Asset:* ${selectedAsset?.name}
👤 *Peminjam:* ${profile.full_name}
📝 *Tujuan:* ${purpose}

⏳ Menunggu approval dari Admin IT.
Anda akan diberitahu via WhatsApp setelah disetujui.`,
        });

        // Notify admin/staff_it about new borrowing request
        const { data: admins } = await supabase
            .from("profiles")
            .select("id, full_name, whatsapp_phone")
            .in("role", ["admin", "staff_it"]);

        if (admins && admins.length > 0) {
            for (const admin of admins) {
                if (admin.whatsapp_phone) {
                    await sendWhatsAppMessage({
                        target: formatPhoneNumber(admin.whatsapp_phone),
                        message: `📦 *REQUEST PEMINJAMAN BARU*

👤 *Peminjam:* ${profile.full_name}
📦 *Asset:* ${selectedAsset?.name}
📝 *Tujuan:* ${purpose}

Silakan login ke IT Helpdesk untuk approve/reject.`,
                    });
                }
            }
        }

        return NextResponse.json({ status: "borrowing_created", borrowingId: borrowing.id });
    }

    return NextResponse.json({ status: "unknown_step" });
}

// Fonnte sends GET for verification
export async function GET() {
    return NextResponse.json({ status: "Webhook active" });
}
