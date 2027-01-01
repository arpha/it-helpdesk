import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
    createDriveResumableUploadSession,
    isGoogleDriveConfigured,
} from "@/lib/google-drive/client";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    try {
        if (!isGoogleDriveConfigured()) {
            return NextResponse.json({ configured: false }, { status: 200 });
        }

        const body = (await request.json()) as {
            assetId?: string;
            vendorId?: string;
            servicePin?: string;
            fileName?: string;
            mimeType?: string;
            fileSize?: number;
        };

        const assetId = (body.assetId || "").trim();
        const vendorId = (body.vendorId || "").trim();
        const servicePin = (body.servicePin || "").trim();
        const fileName = (body.fileName || "").trim();
        const fileSize = Number(body.fileSize || 0);
        const mimeType = body.mimeType || "image/jpeg";

        if (!assetId || !vendorId || !servicePin || !fileName || fileSize <= 0) {
            return NextResponse.json(
                { error: "Asset, vendor, PIN, dan file foto wajib diisi." },
                { status: 400 }
            );
        }

        const maxBytes = 25 * 1024 * 1024; // 25 MB max per photo
        if (fileSize > maxBytes) {
            return NextResponse.json(
                { error: "Ukuran foto melebihi batas maksimal 25 MB." },
                { status: 400 }
            );
        }

        const supabase = createAdminClient();
        const [{ data: vendor }, { data: asset }] = await Promise.all([
            supabase
                .from("vendors")
                .select("id, service_pin, is_active")
                .eq("id", vendorId)
                .maybeSingle(),
            supabase
                .from("assets")
                .select("id, name, asset_code")
                .eq("id", assetId)
                .maybeSingle(),
        ]);

        if (!vendor || !vendor.is_active || vendor.service_pin !== servicePin) {
            return NextResponse.json(
                { error: "PIN Vendor tidak valid atau vendor tidak aktif." },
                { status: 403 }
            );
        }

        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        const yearFolder = String(new Date().getFullYear());
        const categoryFolder = `Pemeliharaan Vendor - ${asset.asset_code || asset.name}`;
        const origin = request.headers.get("origin");

        const { uploadUrl, folderId } = await createDriveResumableUploadSession({
            fileName,
            mimeType,
            fileSize,
            yearFolder,
            categoryFolder,
            origin,
        });

        return NextResponse.json({
            configured: true,
            uploadUrl,
            folderId,
        });
    } catch (error) {
        console.error("Vendor maintenance Drive upload-session error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Gagal membuat sesi upload Google Drive." },
            { status: 500 }
        );
    }
}
