"use client";

import { useState } from "react";
import {
    AlertTriangle,
    Camera,
    CheckCircle2,
    Loader2,
    Wrench,
    X,
} from "lucide-react";
import { SignaturePad } from "@/components/common/signature-pad";

interface PublicVendorOption {
    id: string;
    name: string;
}

interface PublicAssetActionsProps {
    assetId: string;
    assetName: string;
    ownershipStatus: string;
    defaultVendorId?: string | null;
    vendors: PublicVendorOption[];
}

async function uploadPhotoToGoogleDrive({
    file,
    assetId,
    vendorId,
    servicePin,
}: {
    file: File;
    assetId: string;
    vendorId: string;
    servicePin: string;
}): Promise<{ viewUrl: string; driveFileId: string }> {
    const sessionRes = await fetch("/api/public/assets/maintenance-drive/upload-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            assetId,
            vendorId,
            servicePin,
            fileName: file.name,
            mimeType: file.type || "image/jpeg",
            fileSize: file.size,
        }),
    });

    const sessionData = await sessionRes.json();
    if (!sessionRes.ok) {
        throw new Error(sessionData.error || "Gagal memulai upload Google Drive");
    }
    if (!sessionData.configured || !sessionData.uploadUrl) {
        throw new Error("Google Drive belum dikonfigurasi oleh admin.");
    }

    const uploadRes = await fetch(sessionData.uploadUrl, {
        method: "PUT",
        headers: {
            "Content-Type": file.type || "image/jpeg",
        },
        body: file,
    });

    if (!uploadRes.ok) {
        throw new Error("Gagal mengunggah foto ke Google Drive.");
    }

    const drivePayload = (await uploadRes.json()) as { id?: string };
    if (!drivePayload.id) {
        throw new Error("ID file Google Drive tidak diterima.");
    }

    const finalizeRes = await fetch("/api/public/assets/maintenance-drive/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            fileId: drivePayload.id,
            vendorId,
            servicePin,
        }),
    });
    const finalizeData = await finalizeRes.json();
    if (!finalizeRes.ok || !finalizeData.success) {
        throw new Error(finalizeData.error || "Gagal mengaktifkan akses foto Google Drive.");
    }

    return {
        viewUrl: finalizeData.viewUrl || finalizeData.webViewLink || "",
        driveFileId: drivePayload.id,
    };
}

export function PublicAssetActions({
    assetId,
    assetName,
    ownershipStatus,
    defaultVendorId,
    vendors,
}: PublicAssetActionsProps) {
    const [activeMode, setActiveMode] = useState<"none" | "issue" | "vendor">("none");

    // Issue Report State
    const [reporterName, setReporterName] = useState("");
    const [reporterPhone, setReporterPhone] = useState("");
    const [complaint, setComplaint] = useState("");
    const [priority, setPriority] = useState<"low" | "medium" | "high" | "urgent">("medium");
    const [issueSubmitting, setIssueSubmitting] = useState(false);
    const [issueError, setIssueError] = useState<string | null>(null);
    const [issueSuccessCode, setIssueSuccessCode] = useState<string | null>(null);

    // Vendor Maintenance State
    const [vendorId, setVendorId] = useState(defaultVendorId || vendors[0]?.id || "");
    const [servicePin, setServicePin] = useState("");
    const [maintType, setMaintType] = useState<"cleaning" | "repair" | "inspection" | "upgrade">("cleaning");
    const [vendorTechName, setVendorTechName] = useState("");
    const [workOrderNumber, setWorkOrderNumber] = useState("");
    const [maintDesc, setMaintDesc] = useState("");
    const [maintCost, setMaintCost] = useState("");
    const [nextMaintDate, setNextMaintDate] = useState(() => {
        const d = new Date();
        d.setMonth(d.getMonth() + 3);
        return d.toISOString().split("T")[0];
    });
    const [beforeFile, setBeforeFile] = useState<File | null>(null);
    const [afterFile, setAfterFile] = useState<File | null>(null);
    const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
    const [vendorSubmitting, setVendorSubmitting] = useState(false);
    const [vendorError, setVendorError] = useState<string | null>(null);
    const [vendorSuccess, setVendorSuccess] = useState(false);

    const isRented = ownershipStatus === "rent";

    const handleIssueSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIssueError(null);
        setIssueSubmitting(true);
        try {
            const res = await fetch(`/api/public/assets/${assetId}/report-issue`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    reporterName,
                    reporterPhone,
                    complaint,
                    priority,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                setIssueError(data.error || "Gagal mengirim laporan kerusakan.");
                setIssueSubmitting(false);
                return;
            }
            setIssueSuccessCode(data.shortCode);
        } catch {
            setIssueError("Koneksi gagal. Silakan coba lagi.");
        } finally {
            setIssueSubmitting(false);
        }
    };

    const handleVendorSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setVendorError(null);
        if (!vendorId || !servicePin.trim()) {
            setVendorError("Pilih vendor dan masukkan PIN Vendor terlebih dahulu.");
            return;
        }
        if (!signatureDataUrl) {
            setVendorError("Tanda tangan teknisi vendor wajib diisi.");
            return;
        }

        setVendorSubmitting(true);
        try {
            let beforePhotoUrl: string | null = null;
            let beforePhotoDriveId: string | null = null;
            let afterPhotoUrl: string | null = null;
            let afterPhotoDriveId: string | null = null;

            if (beforeFile) {
                const upBefore = await uploadPhotoToGoogleDrive({
                    file: beforeFile,
                    assetId,
                    vendorId,
                    servicePin: servicePin.trim(),
                });
                beforePhotoUrl = upBefore.viewUrl;
                beforePhotoDriveId = upBefore.driveFileId;
            }

            if (afterFile) {
                const upAfter = await uploadPhotoToGoogleDrive({
                    file: afterFile,
                    assetId,
                    vendorId,
                    servicePin: servicePin.trim(),
                });
                afterPhotoUrl = upAfter.viewUrl;
                afterPhotoDriveId = upAfter.driveFileId;
            }

            const res = await fetch(`/api/public/assets/${assetId}/vendor-maintenance`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    vendorId,
                    servicePin: servicePin.trim(),
                    type: maintType,
                    vendorTechnicianName: vendorTechName,
                    workOrderNumber,
                    description: maintDesc,
                    cost: isRented ? 0 : Number(maintCost || 0),
                    nextMaintenance: nextMaintDate || undefined,
                    beforePhotoUrl,
                    beforePhotoDriveId,
                    afterPhotoUrl,
                    afterPhotoDriveId,
                    signatureDataUrl,
                }),
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                setVendorError(data.error || "Gagal menyimpan laporan service vendor.");
                setVendorSubmitting(false);
                return;
            }

            setVendorSuccess(true);
        } catch (err) {
            setVendorError(err instanceof Error ? err.message : "Gagal mengunggah laporan vendor.");
        } finally {
            setVendorSubmitting(false);
        }
    };

    return (
        <div className="space-y-3">
            {/* Two Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                    type="button"
                    onClick={() => setActiveMode(activeMode === "issue" ? "none" : "issue")}
                    className="min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm px-4 py-3 flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
                >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Lapor Kerusakan / Kendala</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveMode(activeMode === "vendor" ? "none" : "vendor")}
                    className="min-h-[48px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold text-sm px-4 py-3 flex items-center justify-center gap-2 backdrop-blur transition cursor-pointer"
                >
                    <Wrench className="w-4 h-4 shrink-0" />
                    <span>Input Laporan Service Vendor</span>
                </button>
            </div>

            {/* User Issue Report Form */}
            {activeMode === "issue" && (
                <div className="rounded-2xl bg-white text-slate-900 p-5 shadow-xl space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div>
                            <h3 className="font-bold text-base">Lapor Kerusakan: {assetName}</h3>
                            <p className="text-xs text-slate-500">
                                Laporan langsung masuk ke antrian tiket IPSRS / IT.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setActiveMode("none")}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {issueSuccessCode ? (
                        <div className="text-center py-4 space-y-2">
                            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                            <p className="font-bold text-base">Laporan Berhasil Dikirim!</p>
                            <p className="text-xs text-slate-600">
                                Kode Tiket: <span className="font-mono font-bold">#{issueSuccessCode}</span>
                            </p>
                        </div>
                    ) : (
                        <form onSubmit={handleIssueSubmit} className="space-y-3">
                            {issueError && (
                                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-medium">
                                    {issueError}
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Nama Pelapor *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={reporterName}
                                    onChange={(e) => setReporterName(e.target.value)}
                                    placeholder="Contoh: Ns. Rina (Ruang Melati)"
                                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    No. WhatsApp (Opsional)
                                </label>
                                <input
                                    type="tel"
                                    value={reporterPhone}
                                    onChange={(e) => setReporterPhone(e.target.value)}
                                    placeholder="0812xxxxxxxx"
                                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Tingkat Urgensi
                                </label>
                                <select
                                    value={priority}
                                    onChange={(e) => setPriority(e.target.value as "low" | "medium" | "high" | "urgent")}
                                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white"
                                >
                                    <option value="medium">Sedang (Normal)</option>
                                    <option value="high">Tinggi (Ruangan Panas / Mengganggu)</option>
                                    <option value="urgent">Darurat (Ruang Kritis / IGD / ICU / OK)</option>
                                    <option value="low">Rendah</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Keluhan / Kerusakan *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={complaint}
                                    onChange={(e) => setComplaint(e.target.value)}
                                    placeholder="Contoh: AC menetes air dan tidak dingin..."
                                    className="w-full rounded-xl border border-slate-300 p-3 text-base"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={issueSubmitting}
                                className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {issueSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                                <span>{issueSubmitting ? "Mengirim..." : "Kirim Laporan Kerusakan"}</span>
                            </button>
                        </form>
                    )}
                </div>
            )}

            {/* Third-Party Vendor Maintenance Report Form */}
            {activeMode === "vendor" && (
                <div className="rounded-2xl bg-white text-slate-900 p-5 shadow-xl space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div>
                            <h3 className="font-bold text-base">Laporan Pemeliharaan Pihak Ketiga</h3>
                            <p className="text-xs text-slate-500">
                                Foto Before/After otomatis tersimpan ke Google Drive RS.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setActiveMode("none")}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {vendorSuccess ? (
                        <div className="text-center py-4 space-y-2">
                            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                            <p className="font-bold text-base">Laporan Service Vendor Tersimpan!</p>
                            <p className="text-xs text-slate-600">
                                Laporan masuk dengan status <strong>Menunggu Verifikasi IPSRS</strong>.
                            </p>
                        </div>
                    ) : vendors.length === 0 ? (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                            Belum ada data Vendor aktif yang terdaftar di sistem. Hubungi admin IPSRS untuk mendaftarkan vendor terlebih dahulu.
                        </div>
                    ) : (
                        <form onSubmit={handleVendorSubmit} className="space-y-3.5">
                            {vendorError && (
                                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-medium">
                                    {vendorError}
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        Nama Perusahaan Vendor *
                                    </label>
                                    <select
                                        required
                                        value={vendorId}
                                        onChange={(e) => setVendorId(e.target.value)}
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white"
                                    >
                                        {vendors.map((v) => (
                                            <option key={v.id} value={v.id}>
                                                {v.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        PIN Vendor *
                                    </label>
                                    <input
                                        type="password"
                                        inputMode="numeric"
                                        required
                                        value={servicePin}
                                        onChange={(e) => setServicePin(e.target.value)}
                                        placeholder="Masukkan PIN"
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        Nama Teknisi Vendor *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={vendorTechName}
                                        onChange={(e) => setVendorTechName(e.target.value)}
                                        placeholder="Nama teknisi pelaksana"
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        Jenis Pemeliharaan *
                                    </label>
                                    <select
                                        value={maintType}
                                        onChange={(e) =>
                                            setMaintType(
                                                e.target.value as "cleaning" | "repair" | "inspection" | "upgrade"
                                            )
                                        }
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white"
                                    >
                                        <option value="cleaning">Cuci AC / Cleaning</option>
                                        <option value="repair">Perbaikan / Isi Freon</option>
                                        <option value="inspection">Pengecekan Berkala</option>
                                        <option value="upgrade">Penggantian Unit / Upgrade</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        No. SPK / Nota (Opsional)
                                    </label>
                                    <input
                                        type="text"
                                        value={workOrderNumber}
                                        onChange={(e) => setWorkOrderNumber(e.target.value)}
                                        placeholder="Contoh: SPK-012"
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        Jadwal Service Berikutnya
                                    </label>
                                    <input
                                        type="date"
                                        value={nextMaintDate}
                                        onChange={(e) => setNextMaintDate(e.target.value)}
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white"
                                    />
                                </div>
                            </div>

                            {!isRented ? (
                                <div>
                                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                                        Biaya Service Rp (Opsional)
                                    </label>
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        value={maintCost}
                                        onChange={(e) => setMaintCost(e.target.value)}
                                        placeholder="0"
                                        className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                                    />
                                </div>
                            ) : (
                                <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-800 font-medium">
                                    Status Aset: <strong>SEWA</strong> — Biaya pemeliharaan ditanggung kontrak sewa (Rp 0).
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Rincian Pekerjaan & Kondisi AC *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={maintDesc}
                                    onChange={(e) => setMaintDesc(e.target.value)}
                                    placeholder="Contoh: Cuci indoor/outdoor, cek tekanan freon R32 normal 140 psi..."
                                    className="w-full rounded-xl border border-slate-300 p-3 text-base"
                                />
                            </div>

                            {/* Google Drive Before/After Photos */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 p-3 text-center cursor-pointer hover:bg-slate-50">
                                    <Camera className="w-5 h-5 text-slate-500" />
                                    <span className="text-xs font-semibold text-slate-700">
                                        {beforeFile ? beforeFile.name : "Foto Before (Google Drive)"}
                                    </span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        capture="environment"
                                        className="hidden"
                                        onChange={(e) => setBeforeFile(e.target.files?.[0] || null)}
                                    />
                                </label>
                                <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 p-3 text-center cursor-pointer hover:bg-slate-50">
                                    <Camera className="w-5 h-5 text-slate-500" />
                                    <span className="text-xs font-semibold text-slate-700">
                                        {afterFile ? afterFile.name : "Foto After (Google Drive)"}
                                    </span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        capture="environment"
                                        className="hidden"
                                        onChange={(e) => setAfterFile(e.target.files?.[0] || null)}
                                    />
                                </label>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Tanda Tangan Teknisi Vendor *
                                </label>
                                <SignaturePad onChange={setSignatureDataUrl} height={150} />
                            </div>

                            <button
                                type="submit"
                                disabled={vendorSubmitting}
                                className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {vendorSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                                <span>
                                    {vendorSubmitting
                                        ? "Mengunggah & Menyimpan..."
                                        : "Kirim Laporan Pemeliharaan"}
                                </span>
                            </button>
                        </form>
                    )}
                </div>
            )}
        </div>
    );
}
