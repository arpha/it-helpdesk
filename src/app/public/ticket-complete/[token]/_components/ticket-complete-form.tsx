"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, ChevronDown, Loader2, MapPin, Plus, Search, UserCheck, Wrench, X } from "lucide-react";
import type { TicketCompletionContext } from "@/lib/tickets/action-token";

interface SearchableOption {
    value: string;
    label: string;
    sublabel?: string;
    highlightWarn?: boolean;
}

function SearchableSelect({
    value,
    onChange,
    options,
    placeholder,
    searchPlaceholder,
    emptyText,
}: {
    value: string;
    onChange: (val: string) => void;
    options: SearchableOption[];
    placeholder: string;
    searchPlaceholder: string;
    emptyText: string;
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const containerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const handleOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, []);

    const selected = options.find((o) => o.value === value);
    const q = query.trim().toLowerCase();
    const filtered = q
        ? options.filter(
              (o) =>
                  o.label.toLowerCase().includes(q) ||
                  (o.sublabel && o.sublabel.toLowerCase().includes(q))
          )
        : options;

    return (
        <div ref={containerRef} className="relative flex-1 min-w-0">
            <button
                type="button"
                onClick={() => {
                    setOpen((prev) => !prev);
                    setQuery("");
                }}
                className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs text-slate-900 hover:bg-slate-50"
            >
                <span className={`truncate ${selected ? "font-medium text-slate-900" : "text-slate-400"}`}>
                    {selected ? selected.label : placeholder}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {open && (
                <div className="absolute left-0 right-0 z-50 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 bg-slate-50/70">
                        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <input
                            type="text"
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={searchPlaceholder}
                            className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                        />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                        {filtered.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-slate-400">
                                {emptyText}
                            </div>
                        ) : (
                            filtered.map((opt) => {
                                const isSel = opt.value === value;
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => {
                                            onChange(opt.value === value ? "" : opt.value);
                                            setOpen(false);
                                        }}
                                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs hover:bg-slate-50 ${
                                            isSel ? "bg-blue-50/60 font-semibold text-blue-900" : "text-slate-800"
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="truncate">{opt.label}</div>
                                            {opt.sublabel && (
                                                <div
                                                    className={`text-[11px] ${
                                                        opt.highlightWarn ? "text-amber-700 font-medium" : "text-slate-500"
                                                    }`}
                                                >
                                                    {opt.sublabel}
                                                </div>
                                            )}
                                        </div>
                                        {isSel && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

const REPAIR_TYPES_BY_CATEGORY: Record<string, string[]> = {
    hardware: ["Repair / Replacement", "Upgrade", "Cleaning", "Inspection / Troubleshooting"],
    software: ["Installation / Reinstallation", "Update / Patching", "Configuration / Setup", "Troubleshooting / Bug Fixing"],
    data: ["Backup & Restore", "Data Recovery", "Data Migration", "Data Cleanup / Sanitization"],
    network: ["Installation & Cabling", "Network Configuration", "Network Repair / Troubleshooting", "Maintenance & Optimization"],
    listrik: ["Perbaikan Panel / Instalasi Listrik", "Penggantian Komponen / MCB / Lampu", "Pengecekan Tegangan & Beban", "Upgrade"],
    hvac: ["Cuci AC & Pembersihan Filter", "Isi Freon & Perbaikan Kebocoran", "Perbaikan Kompresor / Fan / Termostat", "Pemeriksaan & Diagnosa"],
    plumbing: ["Perbaikan Pipa Bocor / Sambungan", "Pembersihan Saluran Mampet", "Penggantian Pompa / Kran / Valve", "Pemeriksaan & Diagnosa"],
    sipil: ["Perbaikan Bangunan / Pintu / Plafon", "Pengecatan & Perapihan", "Penggantian Komponen", "Pemeriksaan & Diagnosa"],
    gas_medis: ["Perbaikan Kebocoran / Valve Gas Medis", "Pengecekan Tekanan & Regulator", "Penggantian Komponen", "Pemeriksaan Berkala"],
    sarana_lain: ["Perbaikan Sarana Umum", "Penggantian Komponen", "Pembersihan", "Pemeriksaan Berkala"],
};

export function TicketCompleteForm({
    token,
    context,
}: {
    token: string;
    context: TicketCompletionContext;
}) {
    const ticket = context.ticket!;
    const technician = context.technician!;
    const categories = context.categories || [];
    const items = context.items || [];
    const assets = context.assets || [];

    const [resolutionNotes, setResolutionNotes] = useState("");
    const [category, setCategory] = useState(
        categories.some((c) => c.slug === ticket.category)
            ? ticket.category
            : categories[0]?.slug || ticket.category
    );
    const [repairType, setRepairType] = useState(
        (REPAIR_TYPES_BY_CATEGORY[ticket.category] || REPAIR_TYPES_BY_CATEGORY.sarana_lain)[0]
    );
    const [assetId, setAssetId] = useState(ticket.assetId || "");
    const [parts, setParts] = useState<
        { item_id: string; quantity: number; emergency_unit_price?: number }[]
    >([]);
    const [emergencyNewItems, setEmergencyNewItems] = useState<
        { name: string; unit: string; quantity: number; unit_price: number }[]
    >([]);
    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [completed, setCompleted] = useState(false);

    const repairOptions = REPAIR_TYPES_BY_CATEGORY[category] || REPAIR_TYPES_BY_CATEGORY.sarana_lain;

    const handleCategoryChange = (nextSlug: string) => {
        setCategory(nextSlug);
        const opts = REPAIR_TYPES_BY_CATEGORY[nextSlug] || REPAIR_TYPES_BY_CATEGORY.sarana_lain;
        setRepairType(opts[0]);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);
        setSubmitting(true);

        try {
            const res = await fetch("/api/public/ticket-complete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    token,
                    resolutionNotes,
                    category,
                    repairType,
                    assetId: assetId || undefined,
                    parts: parts.filter((p) => p.item_id && p.quantity > 0),
                    emergencyNewItems: emergencyNewItems.filter((n) => n.name.trim() && n.quantity > 0),
                }),
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                setErrorMsg(data.error || "Gagal menyelesaikan tiket.");
                setSubmitting(false);
                return;
            }

            setCompleted(true);
        } catch {
            setErrorMsg("Koneksi gagal. Silakan coba lagi.");
            setSubmitting(false);
        }
    };

    if (completed) {
        return (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center shadow-sm space-y-3">
                <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">Tiket Berhasil Diselesaikan!</h2>
                <p className="text-sm text-slate-600">
                    Status tiket <span className="font-mono font-semibold">#{ticket.shortCode}</span> telah diperbarui menjadi{" "}
                    <strong>Selesai</strong> dan konfirmasi telah dikirim ke pemohon.
                </p>
                <p className="text-xs text-slate-400 pt-2">
                    Halaman ini menggunakan link sekali pakai dan kini sudah tidak aktif. Anda dapat menutup tab ini.
                </p>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            {/* Ticket Summary Card */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-md bg-slate-100 text-slate-700">
                        #{ticket.shortCode}
                    </span>
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                        {ticket.unitScope.toUpperCase()}
                    </span>
                </div>

                <h2 className="text-lg font-bold text-slate-900 leading-snug">{ticket.title}</h2>

                <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                    {ticket.locationName && (
                        <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {ticket.locationName}
                        </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <UserCheck className="w-3.5 h-3.5" />
                        Teknisi: {technician.fullName}
                    </span>
                </div>

                {ticket.description && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-600 whitespace-pre-line">
                        {ticket.description}
                    </div>
                )}
            </div>

            {/* Completion Form */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-4">
                {errorMsg && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-medium text-rose-700">
                        {errorMsg}
                    </div>
                )}

                <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Catatan Solusi / Tindakan Perbaikan *
                    </label>
                    <textarea
                        required
                        rows={3}
                        value={resolutionNotes}
                        onChange={(e) => setResolutionNotes(e.target.value)}
                        placeholder="Jelaskan tindakan perbaikan yang sudah dilakukan..."
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                </div>

                {categories.length > 0 && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Kategori Tiket
                        </label>
                        <select
                            value={category}
                            onChange={(e) => handleCategoryChange(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                        >
                            {categories.map((c) => (
                                <option key={c.slug} value={c.slug}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Tipe Perbaikan
                    </label>
                    <select
                        value={repairType}
                        onChange={(e) => setRepairType(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    >
                        {repairOptions.map((opt) => (
                            <option key={opt} value={opt}>
                                {opt}
                            </option>
                        ))}
                    </select>
                </div>

                {assets.length > 0 && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Aset Terkait (Opsional)
                        </label>
                        <SearchableSelect
                            value={assetId}
                            onChange={setAssetId}
                            placeholder="-- Tidak ada aset terkait --"
                            searchPlaceholder="Cari nama atau kode aset..."
                            emptyText="Aset tidak ditemukan."
                            options={assets.map((a) => ({
                                value: a.id,
                                label: `${a.name} (${a.asset_code})`,
                                sublabel: a.locationName || undefined,
                            }))}
                        />
                    </div>
                )}

                {/* Spareparts */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Sparepart / Material (Opsional)
                        </label>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={() => setParts([...parts, { item_id: "", quantity: 1 }])}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                <Plus className="w-3.5 h-3.5" /> Tambah Barang
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    setEmergencyNewItems([
                                        ...emergencyNewItems,
                                        { name: "", unit: "pcs", quantity: 1, unit_price: 0 },
                                    ])
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                                <Plus className="w-3.5 h-3.5" /> Beli Dadakan (Baru)
                            </button>
                        </div>
                    </div>

                    {parts.map((part, idx) => {
                        const selected = items.find((i) => i.id === part.item_id);
                        const shortfall = selected
                            ? Math.max(0, part.quantity - Math.max(0, selected.stock_quantity))
                            : 0;
                        return (
                            <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                                <div className="flex gap-2">
                                    <SearchableSelect
                                        value={part.item_id}
                                        onChange={(val) => {
                                            const next = [...parts];
                                            next[idx] = { ...next[idx], item_id: val };
                                            setParts(next);
                                        }}
                                        placeholder="Pilih atau cari barang gudang..."
                                        searchPlaceholder="Ketik nama barang..."
                                        emptyText="Barang tidak ditemukan."
                                        options={items.map((item) => ({
                                            value: item.id,
                                            label: item.name,
                                            sublabel:
                                                item.stock_quantity <= 0
                                                    ? `Stok: 0 ${item.unit} (Otomatis Beli Dadakan)`
                                                    : `Stok: ${item.stock_quantity} ${item.unit}`,
                                            highlightWarn: item.stock_quantity <= 0,
                                        }))}
                                    />
                                    <input
                                        type="number"
                                        min={1}
                                        value={part.quantity}
                                        onChange={(e) => {
                                            const next = [...parts];
                                            next[idx] = { ...next[idx], quantity: parseInt(e.target.value) || 1 };
                                            setParts(next);
                                        }}
                                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-center text-slate-900"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setParts(parts.filter((_, i) => i !== idx))}
                                        className="p-2 text-slate-400 hover:text-rose-600"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                                {shortfall > 0 && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
                                        <span>Stok kurang {shortfall} → otomatis Pembelian Dadakan</span>
                                        <input
                                            type="number"
                                            min={0}
                                            placeholder={`Harga Rp (${selected?.price || 0})`}
                                            value={part.emergency_unit_price ?? ""}
                                            onChange={(e) => {
                                                const next = [...parts];
                                                next[idx] = {
                                                    ...next[idx],
                                                    emergency_unit_price:
                                                        e.target.value === "" ? undefined : parseInt(e.target.value) || 0,
                                                };
                                                setParts(next);
                                            }}
                                            className="w-32 rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs text-slate-900"
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {emergencyNewItems.map((newItem, idx) => (
                        <div key={`new-${idx}`} className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                            <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                                <span>Beli Dadakan — Barang Baru</span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setEmergencyNewItems(emergencyNewItems.filter((_, i) => i !== idx))
                                    }
                                    className="text-amber-700 hover:text-rose-600"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="grid grid-cols-12 gap-1.5">
                                <input
                                    placeholder="Nama barang"
                                    value={newItem.name}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], name: e.target.value };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                />
                                <input
                                    type="number"
                                    min={1}
                                    placeholder="Qty"
                                    value={newItem.quantity}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], quantity: parseInt(e.target.value) || 1 };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-2 rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                                />
                                <input
                                    placeholder="Satuan"
                                    value={newItem.unit}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], unit: e.target.value };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-2 rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                                />
                                <input
                                    type="number"
                                    min={0}
                                    placeholder="Harga Rp"
                                    value={newItem.unit_price || ""}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], unit_price: parseInt(e.target.value) || 0 };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-3 rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                                />
                            </div>
                        </div>
                    ))}
                </div>

                <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold py-3 px-4 text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
                >
                    {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                        <Wrench className="w-4 h-4" />
                    )}
                    <span>{submitting ? "Menyimpan..." : "Selesaikan Tiket Sekarang"}</span>
                </button>
            </div>
        </form>
    );
}
