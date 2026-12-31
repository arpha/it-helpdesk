"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, FileText, Loader2, PenTool, Printer } from "lucide-react";
import { SignaturePad } from "@/components/common/signature-pad";
import type { TicketBaDetails } from "@/lib/tickets/ba-helper";

function formatBaDate(iso: string | null): string {
    if (!iso) {
        return new Date().toLocaleString("id-ID", {
            day: "2-digit",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Jakarta",
        });
    }
    return new Date(iso).toLocaleString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
    });
}

export function TicketBaView({
    initialBa,
    signToken,
}: {
    initialBa: TicketBaDetails;
    signToken?: string;
}) {
    const [ba, setBa] = useState<TicketBaDetails>(initialBa);
    const [signerName, setSignerName] = useState(initialBa.requesterName || "");
    const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
    const [savingSign, setSavingSign] = useState(false);
    const [signError, setSignError] = useState<string | null>(null);
    const [showBaPreviewOnMobile, setShowBaPreviewOnMobile] = useState(!signToken || Boolean(initialBa.requesterSignatureUrl));

    const canSign = Boolean(signToken && !ba.requesterSignatureUrl);

    const handleSubmitSignature = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!signToken) return;
        if (!signerName.trim()) {
            setSignError("Nama terang pemohon wajib diisi.");
            return;
        }
        if (!signatureDataUrl) {
            setSignError("Silakan goreskan tanda tangan pemohon terlebih dahulu.");
            return;
        }

        setSignError(null);
        setSavingSign(true);
        try {
            const res = await fetch("/api/public/ticket-ba/sign", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ticketId: ba.id,
                    signToken,
                    signerName: signerName.trim(),
                    signatureDataUrl,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                setSignError(data.error || "Gagal menyimpan tanda tangan");
                setSavingSign(false);
                return;
            }

            setBa((prev) => ({
                ...prev,
                baNumber: data.baNumber || prev.baNumber,
                requesterSignedName: data.requesterSignedName,
                requesterSignatureUrl: data.requesterSignatureUrl,
                requesterSignedAt: data.requesterSignedAt,
                canSignWithToken: false,
            }));
        } catch {
            setSignError("Koneksi gagal. Silakan coba lagi.");
        } finally {
            setSavingSign(false);
        }
    };

    const unitTitle =
        ba.unitScope === "ipsrs"
            ? "INSTALASI PEMELIHARAAN SARANA & PRASARANA (IPSRS)"
            : "INSTALASI SIMRS & TEKNOLOGI INFORMASI";

    return (
        <div className={`max-w-2xl mx-auto p-4 sm:p-6 space-y-4 ${canSign ? "pb-28 sm:pb-6" : ""}`}>
            {/* Top Action Bar (hidden when printing) */}
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Tiket Selesai — Berita Acara</span>
                </div>
                <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                >
                    <Printer className="w-4 h-4" />
                    <span>Cetak / Simpan PDF</span>
                </button>
            </div>

            {/* Mobile-first: Interactive Requester Signature Card placed prominently when awaiting signature */}
            {canSign && (
                <form
                    id="ba-sign-form"
                    onSubmit={handleSubmitSignature}
                    className="rounded-3xl bg-white border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4 print:hidden"
                >
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                            <PenTool className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base font-bold text-slate-900 leading-snug">
                                Tanda Tangan Pemohon
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                No. BA <span className="font-mono font-semibold text-slate-700">{ba.baNumber}</span> • Serahkan HP ke pemohon untuk tanda tangan serah terima.
                            </p>
                        </div>
                    </div>

                    {signError && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700">
                            {signError}
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Nama Terang Pemohon *
                        </label>
                        <input
                            type="text"
                            required
                            value={signerName}
                            onChange={(e) => setSignerName(e.target.value)}
                            placeholder="Nama lengkap pemohon / petugas ruangan"
                            className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Goresan Tanda Tangan *
                        </label>
                        <SignaturePad onChange={setSignatureDataUrl} height={190} />
                    </div>

                    {/* Desktop submit button */}
                    <button
                        type="submit"
                        disabled={savingSign}
                        className="hidden sm:flex w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
                    >
                        {savingSign && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{savingSign ? "Menyimpan Tanda Tangan..." : "Simpan Tanda Tangan & Terbitkan BA"}</span>
                    </button>
                </form>
            )}

            {/* Toggle BA Preview on Mobile when awaiting signature */}
            {canSign && (
                <button
                    type="button"
                    onClick={() => setShowBaPreviewOnMobile((v) => !v)}
                    className="sm:hidden w-full rounded-2xl bg-white border border-slate-200 px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-700 print:hidden"
                >
                    <span>{showBaPreviewOnMobile ? "Sembunyikan Dokumen BA" : "Lihat Detail Dokumen BA"}</span>
                    {showBaPreviewOnMobile ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
            )}

            {/* Official Berita Acara Document */}
            <div className={`${canSign && !showBaPreviewOnMobile ? "hidden sm:block" : "block"} rounded-2xl bg-white border border-slate-200 p-5 sm:p-8 shadow-xs space-y-5 text-slate-900 print:block print:border-0 print:shadow-none print:p-0`}>
                {/* Kop / Header */}
                <div className="border-b-2 border-slate-900 pb-4 text-center space-y-1">
                    <div className="text-xs font-bold tracking-widest uppercase text-slate-500">
                        {unitTitle}
                    </div>
                    <h1 className="text-lg sm:text-xl font-extrabold tracking-tight uppercase">
                        BERITA ACARA PENYELESAIAN PEKERJAAN
                    </h1>
                    <div className="text-xs font-mono font-semibold text-slate-600">
                        No: {ba.baNumber}
                    </div>
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-slate-50 rounded-xl p-4 border border-slate-200/80 print:bg-white">
                    <div>
                        <div className="text-xs text-slate-500">ID Tiket</div>
                        <div className="font-mono font-semibold">#{ba.shortCode}</div>
                    </div>
                    <div>
                        <div className="text-xs text-slate-500">Tanggal Selesai</div>
                        <div className="font-medium">{formatBaDate(ba.resolvedAt)} WIB</div>
                    </div>
                    <div>
                        <div className="text-xs text-slate-500">Lokasi / Unit Ruangan</div>
                        <div className="font-semibold">{ba.locationName || "-"}</div>
                    </div>
                    <div>
                        <div className="text-xs text-slate-500">Pelapor / Pemohon</div>
                        <div className="font-medium">{ba.requesterName || "-"}</div>
                    </div>
                    {ba.assetName && (
                        <div className="sm:col-span-2">
                            <div className="text-xs text-slate-500">Aset Terkait</div>
                            <div className="font-medium">{ba.assetName}</div>
                        </div>
                    )}
                </div>

                {/* Work Summary */}
                <div className="space-y-3 text-sm">
                    <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                            Permasalahan / Keluhan
                        </div>
                        <div className="font-semibold text-slate-900">{ba.title}</div>
                    </div>

                    <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                            Tindakan Perbaikan & Hasil
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3 bg-slate-50/50 text-slate-800 whitespace-pre-line print:bg-white">
                            {ba.resolutionNotes || "Pekerjaan telah diselesaikan dengan baik."}
                        </div>
                    </div>

                    {ba.parts.length > 0 && (
                        <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                Sparepart / Material Digunakan
                            </div>
                            <div className="overflow-hidden rounded-xl border border-slate-200">
                                <table className="w-full text-xs">
                                    <thead className="bg-slate-100 text-slate-700">
                                        <tr>
                                            <th className="text-left px-3 py-2 font-semibold">Nama Barang</th>
                                            <th className="text-right px-3 py-2 font-semibold">Jumlah</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {ba.parts.map((p, idx) => (
                                            <tr key={idx}>
                                                <td className="px-3 py-2">{p.name}</td>
                                                <td className="px-3 py-2 text-right font-semibold">
                                                    {p.quantity} {p.unit}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>

                {/* Signature Section */}
                <div className="pt-4 border-t border-slate-200 grid grid-cols-2 gap-4 sm:gap-8 items-start">
                    {/* Technician */}
                    <div className="text-center flex flex-col">
                        <div className="text-xs text-slate-500">Teknisi Pelaksana,</div>
                        <div className="h-24 flex items-center justify-center my-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                <FileText className="w-3.5 h-3.5" />
                                Terverifikasi Sistem
                            </span>
                        </div>
                        <div className="border-t border-slate-300 pt-1.5">
                            <div className="font-semibold text-sm">{ba.technicianName}</div>
                            {ba.resolvedAt && (
                                <div className="text-[11px] text-slate-400">
                                    {formatBaDate(ba.resolvedAt)} WIB
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Requester Signature */}
                    <div className="text-center flex flex-col">
                        <div className="text-xs text-slate-500">Pemohon / Mengetahui Ruangan,</div>
                        {ba.requesterSignatureUrl ? (
                            <>
                                <div className="h-24 flex items-center justify-center my-2">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={ba.requesterSignatureUrl}
                                        alt="Tanda tangan pemohon"
                                        className="max-h-24 object-contain"
                                    />
                                </div>
                                <div className="border-t border-slate-300 pt-1.5">
                                    <div className="font-semibold text-sm">
                                        {ba.requesterSignedName || ba.requesterName || "Pemohon"}
                                    </div>
                                    {ba.requesterSignedAt && (
                                        <div className="text-[11px] text-slate-400">
                                            TTD: {formatBaDate(ba.requesterSignedAt)} WIB
                                        </div>
                                    )}
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="h-24 flex items-center justify-center my-2 text-xs text-amber-700 bg-amber-50/70 rounded-xl border border-dashed border-amber-300 px-3">
                                    Menunggu Tanda Tangan Pemohon
                                </div>
                                <div className="border-t border-slate-300 pt-1.5">
                                    <div className="font-semibold text-sm text-slate-400">
                                        {ba.requesterName || "Pemohon"}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Mobile Sticky Submit Bar for Requester Signature */}
            {canSign && (
                <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] print:hidden">
                    <button
                        type="submit"
                        form="ba-sign-form"
                        disabled={savingSign}
                        className="w-full min-h-[50px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60"
                    >
                        {savingSign && <Loader2 className="w-5 h-5 animate-spin" />}
                        <span>{savingSign ? "Menyimpan..." : "Simpan TTD & Terbitkan BA"}</span>
                    </button>
                </div>
            )}
        </div>
    );
}
