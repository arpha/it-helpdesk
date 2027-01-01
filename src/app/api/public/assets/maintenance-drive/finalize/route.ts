import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
    isGoogleDriveConfigured,
    makeDriveFileReadable,
} from "@/lib/google-drive/client";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    try {
        if (!isGoogleDriveConfigured()) {
            return NextResponse.json(
                { error: "Google Drive belum dikonfigurasi." },
                { status: 400 }
            );
        }

        const body = (await request.json()) as {
            fileId?: string;
            vendorId?: string;
            servicePin?: string;
        };

        const fileId = (body.fileId || "").trim();
        const vendorId = (body.vendorId || "").trim();
        const servicePin = (body.servicePin || "").trim();

        if (!fileId || !vendorId || !servicePin) {
            return NextResponse.json(
                { error: "fileId, vendorId, dan PIN wajib diisi." },
                { status: 400 }
            );
        }

        const supabase = createAdminClient();
        const { data: vendor } = await supabase
            .from("vendors")
            .select("id, service_pin, is_active")
            .eq("id", vendorId)
            .maybeSingle();

        if (!vendor || !vendor.is_active || vendor.service_pin !== servicePin) {
            return NextResponse.json(
                { error: "PIN Vendor tidak valid." },
                { status: 403 }
            );
        }

        const urls = await makeDriveFileReadable(fileId);
        return NextResponse.json({ success: true, ...urls });
    } catch (error) {
        console.error("Vendor maintenance Drive finalize error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Gagal mengaktifkan akses foto Google Drive." },
            { status: 500 }
        );
    }
}
