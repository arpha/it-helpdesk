import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { uploadBaSignaturePng } from "@/lib/tickets/ba-helper";

export const dynamic = "force-dynamic";

interface VendorMaintenanceBody {
    vendorId: string;
    servicePin: string;
    type: "cleaning" | "repair" | "inspection" | "upgrade";
    vendorTechnicianName: string;
    workOrderNumber?: string;
    description: string;
    cost?: number;
    performedAt?: string;
    nextMaintenance?: string;
    notes?: string;
    beforePhotoUrl?: string | null;
    beforePhotoDriveId?: string | null;
    afterPhotoUrl?: string | null;
    afterPhotoDriveId?: string | null;
    signatureDataUrl?: string | null;
}

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id: assetId } = await params;
        const body = (await request.json()) as VendorMaintenanceBody;

        if (!body.vendorId || !body.servicePin || !body.vendorTechnicianName?.trim() || !body.description?.trim()) {
            return NextResponse.json(
                { error: "Vendor, PIN, nama teknisi vendor, dan tindakan wajib diisi." },
                { status: 400 }
            );
        }

        const supabase = createAdminClient();
        const [{ data: vendor }, { data: asset }] = await Promise.all([
            supabase
                .from("vendors")
                .select("id, name, service_pin, is_active")
                .eq("id", body.vendorId)
                .maybeSingle(),
            supabase
                .from("assets")
                .select("id, name, unit_scope, ownership_status")
                .eq("id", assetId)
                .maybeSingle(),
        ]);

        if (!vendor || !vendor.is_active || vendor.service_pin !== body.servicePin.trim()) {
            return NextResponse.json(
                { error: "PIN Vendor salah atau vendor tidak aktif." },
                { status: 403 }
            );
        }

        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        let signatureUrl: string | null = null;
        if (body.signatureDataUrl) {
            const sigRes = await uploadBaSignaturePng({
                ticketId: `vendor_${assetId}`,
                dataUrl: body.signatureDataUrl,
            });
            if (sigRes.url) {
                signatureUrl = sigRes.url;
            }
        }

        const todayStr = new Date().toISOString().split("T")[0];
        const isRented = asset.ownership_status === "rent";
        const effectiveCost = isRented ? 0 : Math.max(0, Number(body.cost) || 0);

        const { data: inserted, error: insErr } = await supabase
            .from("asset_maintenance")
            .insert({
                asset_id: asset.id,
                unit_scope: asset.unit_scope || "ipsrs",
                vendor_id: vendor.id,
                executor_type: "vendor",
                vendor_technician_name: body.vendorTechnicianName.trim(),
                performed_by: `${vendor.name} (${body.vendorTechnicianName.trim()})`,
                type: body.type || "cleaning",
                description: body.description.trim(),
                notes: body.notes?.trim() || null,
                work_order_number: body.workOrderNumber?.trim() || null,
                cost: effectiveCost,
                performed_at: body.performedAt || todayStr,
                next_maintenance: body.nextMaintenance || null,
                before_photo_url: body.beforePhotoUrl || null,
                before_photo_drive_id: body.beforePhotoDriveId || null,
                after_photo_url: body.afterPhotoUrl || null,
                after_photo_drive_id: body.afterPhotoDriveId || null,
                vendor_signature_url: signatureUrl,
                verification_status: "pending_verification",
            })
            .select("id")
            .single();

        if (insErr || !inserted) {
            return NextResponse.json(
                { error: insErr?.message || "Gagal menyimpan laporan pemeliharaan." },
                { status: 500 }
            );
        }

        return NextResponse.json({
            success: true,
            id: inserted.id,
        });
    } catch (error) {
        console.error("Vendor maintenance submit error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Terjadi kesalahan server." },
            { status: 500 }
        );
    }
}
