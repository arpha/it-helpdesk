import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id: assetId } = await params;
        const body = (await request.json()) as {
            reporterName?: string;
            reporterPhone?: string;
            complaint?: string;
            priority?: "low" | "medium" | "high" | "urgent";
        };

        const reporterName = (body.reporterName || "").trim();
        const complaint = (body.complaint || "").trim();
        const reporterPhone = (body.reporterPhone || "").trim();

        if (!reporterName || !complaint) {
            return NextResponse.json(
                { error: "Nama pelapor dan keluhan kerusakan wajib diisi." },
                { status: 400 }
            );
        }

        const supabase = createAdminClient();
        const { data: asset } = await supabase
            .from("assets")
            .select("id, name, asset_code, unit_scope, location_id, ownership_status, locations(name)")
            .eq("id", assetId)
            .maybeSingle();

        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        // Find fallback admin profile for created_by FK
        const { data: adminProfile } = await supabase
            .from("profiles")
            .select("id")
            .eq("role", "admin")
            .limit(1)
            .maybeSingle();

        if (!adminProfile) {
            return NextResponse.json(
                { error: "Profil sistem tidak tersedia." },
                { status: 500 }
            );
        }

        const unitScope = asset.unit_scope === "ipsrs" ? "ipsrs" : "simrs";
        const locRel = asset.locations as unknown as { name?: string } | { name?: string }[] | null;
        const locName = Array.isArray(locRel) ? locRel[0]?.name : locRel?.name;
        const isAc = /ac|hvac|pendingin|air\s*cond/i.test(asset.name);
        const category = unitScope === "ipsrs" ? (isAc ? "hvac" : "sarana_lain") : "hardware";

        const ownershipLabel = asset.ownership_status === "rent" ? "Aset Sewa" : "Aset Milik Sendiri";
        const title = `[QR] ${asset.name}: ${complaint.slice(0, 60)}${complaint.length > 60 ? "..." : ""}`;
        const description = [
            "Laporan Kerusakan via Scan QR Aset",
            `Pelapor: ${reporterName}`,
            reporterPhone ? `Pengirim (WA): ${reporterPhone}` : null,
            locName ? `Unit/Lokasi: ${locName}` : null,
            `Aset: ${asset.name} (${asset.asset_code}) [${ownershipLabel}]`,
            "",
            "Detail Keluhan:",
            complaint,
        ]
            .filter(Boolean)
            .join("\n");

        const { data: ticket, error: insErr } = await supabase
            .from("tickets")
            .insert({
                title,
                description,
                category,
                priority: body.priority || "medium",
                status: "open",
                unit_scope: unitScope,
                asset_id: asset.id,
                location_id: asset.location_id || null,
                created_by: adminProfile.id,
                assigned_to: null,
            })
            .select("id")
            .single();

        if (insErr || !ticket) {
            return NextResponse.json(
                { error: insErr?.message || "Gagal membuat tiket laporan." },
                { status: 500 }
            );
        }

        return NextResponse.json({
            success: true,
            ticketId: ticket.id,
            shortCode: ticket.id.slice(0, 8).toUpperCase(),
        });
    } catch (error) {
        console.error("QR report-issue error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Terjadi kesalahan server." },
            { status: 500 }
        );
    }
}
