import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
    generateBaNumber,
    hashBaSignToken,
    uploadBaSignaturePng,
} from "@/lib/tickets/ba-helper";
import type { UnitScope } from "@/lib/unit-scope";

interface SignBaPayload {
    ticketId: string;
    signToken: string;
    signerName: string;
    signatureDataUrl: string;
}

export async function POST(request: NextRequest) {
    try {
        const body = (await request.json()) as SignBaPayload;
        const signerName = body.signerName?.trim();

        if (!body.ticketId || !body.signToken || !signerName || !body.signatureDataUrl) {
            return NextResponse.json(
                { error: "Nama pemohon dan tanda tangan wajib diisi" },
                { status: 400 }
            );
        }

        const supabase = createAdminClient();
        const tokenHash = hashBaSignToken(body.signToken);

        const { data: ticket, error: ticketErr } = await supabase
            .from("tickets")
            .select(
                "id, title, description, unit_scope, ba_number, ba_sign_token_hash, requester_signature_url, requester_id, created_by"
            )
            .eq("id", body.ticketId)
            .single();

        if (ticketErr || !ticket) {
            return NextResponse.json({ error: "Tiket tidak ditemukan" }, { status: 404 });
        }

        if (ticket.requester_signature_url) {
            return NextResponse.json(
                { error: "Berita Acara untuk tiket ini sudah ditandatangani" },
                { status: 400 }
            );
        }

        if (!ticket.ba_sign_token_hash || ticket.ba_sign_token_hash !== tokenHash) {
            return NextResponse.json(
                { error: "Token tanda tangan Berita Acara tidak valid atau kedaluwarsa" },
                { status: 403 }
            );
        }

        const uploadRes = await uploadBaSignaturePng({
            ticketId: ticket.id,
            dataUrl: body.signatureDataUrl,
        });

        if (!uploadRes.url) {
            return NextResponse.json(
                { error: uploadRes.error || "Gagal menyimpan tanda tangan" },
                { status: 500 }
            );
        }

        const unitScope = (ticket.unit_scope === "ipsrs" ? "ipsrs" : "simrs") as UnitScope;
        const baNumber = ticket.ba_number || generateBaNumber(ticket.id, unitScope);
        const signedAt = new Date().toISOString();

        const { error: updErr } = await supabase
            .from("tickets")
            .update({
                ba_number: baNumber,
                requester_signed_name: signerName,
                requester_signature_url: uploadRes.url,
                requester_signed_at: signedAt,
                ba_sign_token_hash: null, // Consume sign token (1-time)
                updated_at: signedAt,
            })
            .eq("id", ticket.id);

        if (updErr) {
            return NextResponse.json({ error: updErr.message }, { status: 500 });
        }

        return NextResponse.json({
            success: true,
            baNumber,
            requesterSignedName: signerName,
            requesterSignatureUrl: uploadRes.url,
            requesterSignedAt: signedAt,
        });
    } catch (error) {
        console.error("ticket-ba sign error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Terjadi kesalahan server" },
            { status: 500 }
        );
    }
}
