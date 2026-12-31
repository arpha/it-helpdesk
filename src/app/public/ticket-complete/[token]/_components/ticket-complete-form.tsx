"use client";

import { useEffect, useState } from "react";
import {
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Loader2,
    MapPin,
    Minus,
    Package,
    Plus,
    Search,
    ShoppingBag,
    Trash2,
    UserCheck,
    Wrench,
    X,
} from "lucide-react";
import type { TicketCompletionContext } from "@/lib/tickets/action-token";
import type { TicketBaDetails } from "@/lib/tickets/ba-helper";
import { TicketBaView } from "@/components/tickets/ticket-ba-view";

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

const QUICK_NOTE_TEMPLATES = [
    "Pengecekan & pengetesan fungsi normal kembali",
    "Perbaikan & pembersihan unit selesai",
    "Penggantian komponen rusak & uji coba berhasil",
];

interface PickerOption {
    value: string;
    label: string;
    sublabel?: string;
    highlightWarn?: boolean;
}

function BottomSheetPicker({
    open,
    title,
    searchPlaceholder,
    emptyText,
    options,
    selectedValue,
    onSelect,
    onClose,
}: {
    open: boolean;
    title: string;
    searchPlaceholder: string;
    emptyText: string;
    options: PickerOption[];
    selectedValue?: string;
    onSelect: (val: string) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState("");

    useEffect(() => {
        if (open) {
            setQuery("");
            document.body.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "";
        }
        return () => {
            document.body.style.overflow = "";
        };
    }, [open]);

    if (!open) return null;

    const q = query.trim().toLowerCase();
    const filtered = q
        ? options.filter(
              (o) =>
                  o.label.toLowerCase().includes(q) ||
                  (o.sublabel && o.sublabel.toLowerCase().includes(q))
          )
        : options;

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px]">
            <div className="absolute inset-0" onClick={onClose} />
            <div className="relative w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl flex flex-col max-h-[82vh] animate-in slide-in-from-bottom duration-200">
                {/* Drag handle (mobile) */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                    <div className="w-10 h-1.5 rounded-full bg-slate-300" />
                </div>

                {/* Sheet Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                    <h3 className="text-base font-bold text-slate-900">{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 active:scale-95"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Search Input (16px to prevent iOS auto-zoom) */}
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 focus-within:border-slate-900">
                        <Search className="w-4 h-4 text-slate-400 shrink-0" />
                        <input
                            type="text"
                            autoFocus
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={searchPlaceholder}
                            className="w-full bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery("")}
                                className="text-slate-400 hover:text-slate-700 p-0.5"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 pb-6">
                    {filtered.length === 0 ? (
                        <div className="px-4 py-10 text-center text-sm text-slate-400">
                            {emptyText}
                        </div>
                    ) : (
                        filtered.map((opt) => {
                            const isSel = selectedValue === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                        onSelect(opt.value);
                                        onClose();
                                    }}
                                    className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-slate-100 transition ${
                                        isSel ? "bg-blue-50/70" : "hover:bg-slate-50"
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div
                                            className={`text-sm font-medium truncate ${
                                                isSel ? "text-blue-900 font-semibold" : "text-slate-900"
                                            }`}
                                        >
                                            {opt.label}
                                        </div>
                                        {opt.sublabel && (
                                            <div
                                                className={`text-xs mt-0.5 ${
                                                    opt.highlightWarn
                                                        ? "text-amber-700 font-medium"
                                                        : "text-slate-500"
                                                }`}
                                            >
                                                {opt.sublabel}
                                            </div>
                                        )}
                                    </div>
                                    {isSel && <Check className="w-5 h-5 text-blue-600 shrink-0" />}
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}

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

    const [showDetail, setShowDetail] = useState(false);
    const [showAssetSection, setShowAssetSection] = useState(Boolean(ticket.assetId));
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

    // Bottom sheet picker state
    const [activePicker, setActivePicker] = useState<
        { type: "part"; idx: number | "new" } | { type: "asset" } | null
    >(null);

    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [completed, setCompleted] = useState(false);
    const [completedBa, setCompletedBa] = useState<{
        details: TicketBaDetails;
        signToken: string;
    } | null>(null);

    const repairOptions = REPAIR_TYPES_BY_CATEGORY[category] || REPAIR_TYPES_BY_CATEGORY.sarana_lain;
    const selectedAsset = assets.find((a) => a.id === assetId);

    const handleCategoryChange = (nextSlug: string) => {
        setCategory(nextSlug);
        const opts = REPAIR_TYPES_BY_CATEGORY[nextSlug] || REPAIR_TYPES_BY_CATEGORY.sarana_lain;
        setRepairType(opts[0]);
    };

    const estimatedEmergencyTotal =
        parts.reduce((sum, p) => {
            const item = items.find((i) => i.id === p.item_id);
            if (!item) return sum;
            const shortfall = Math.max(0, p.quantity - Math.max(0, item.stock_quantity));
            if (shortfall <= 0) return sum;
            const unitPrice = p.emergency_unit_price ?? item.price ?? 0;
            return sum + shortfall * unitPrice;
        }, 0) +
        emergencyNewItems.reduce((sum, n) => sum + (n.quantity || 0) * (n.unit_price || 0), 0);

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

            if (data.baDetails && data.baSignToken) {
                setCompletedBa({
                    details: data.baDetails as TicketBaDetails,
                    signToken: data.baSignToken as string,
                });
            }
            setCompleted(true);
        } catch {
            setErrorMsg("Koneksi gagal. Silakan coba lagi.");
            setSubmitting(false);
        }
    };

    if (completed) {
        if (completedBa) {
            return (
                <div className="min-h-screen bg-[#F4F6F8] py-2 print:bg-white print:py-0">
                    <TicketBaView
                        initialBa={completedBa.details}
                        signToken={completedBa.signToken}
                    />
                </div>
            );
        }

        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 p-7 text-center shadow-sm space-y-3">
                    <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                        <CheckCircle2 className="w-9 h-9" />
                    </div>
                    <h2 className="text-xl font-bold text-slate-900">Tiket Selesai!</h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                        Tiket <span className="font-mono font-semibold">#{ticket.shortCode}</span> sudah ditandai{" "}
                        <strong>Selesai</strong> dan notifikasi konfirmasi telah dikirim ke WhatsApp pemohon.
                    </p>
                    <div className="pt-3 text-xs text-slate-400">
                        Tautan sekali pakai telah dinonaktifkan. Anda dapat menutup halaman ini.
                    </div>
                </div>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit} className="min-h-screen flex flex-col">
            {/* Compact Sticky Header */}
            <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-3">
                <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold tracking-wide">
                            SI-MANTAP
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-600">
                            #{ticket.shortCode}
                        </span>
                    </div>
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                        {ticket.unitScope.toUpperCase()}
                    </span>
                </div>
            </header>

            {/* Main Scrollable Content */}
            <main className="flex-1 max-w-lg w-full mx-auto px-4 py-4 pb-32 space-y-4">
                {/* Compact Ticket Summary Card */}
                <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-2.5">
                    {ticket.locationName && (
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>{ticket.locationName}</span>
                        </div>
                    )}

                    <h1 className="text-base font-bold text-slate-900 leading-snug">
                        {ticket.title}
                    </h1>

                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pt-1">
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <UserCheck className="w-3.5 h-3.5" />
                            {technician.fullName}
                        </span>
                        {ticket.description && (
                            <button
                                type="button"
                                onClick={() => setShowDetail((v) => !v)}
                                className="inline-flex items-center gap-1 text-slate-600 font-medium py-1 px-2 rounded-lg hover:bg-slate-100"
                            >
                                <span>{showDetail ? "Tutup detail" : "Lihat detail"}</span>
                                {showDetail ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                )}
                            </button>
                        )}
                    </div>

                    {showDetail && ticket.description && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-600 whitespace-pre-line leading-relaxed">
                            {ticket.description}
                        </div>
                    )}
                </section>

                {errorMsg && (
                    <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-sm font-medium text-rose-700">
                        {errorMsg}
                    </div>
                )}

                {/* Category Pills */}
                {categories.length > 0 && (
                    <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-2.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Kategori Pekerjaan
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            {categories.map((cat) => {
                                const isSelected = category === cat.slug;
                                return (
                                    <button
                                        key={cat.slug}
                                        type="button"
                                        onClick={() => handleCategoryChange(cat.slug)}
                                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold text-left transition active:scale-[0.98] ${
                                            isSelected
                                                ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                        }`}
                                    >
                                        <span className="line-clamp-2">{cat.name}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                )}

                {/* Repair Type + Resolution Notes */}
                <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-4">
                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Tipe Perbaikan
                        </label>
                        <select
                            value={repairType}
                            onChange={(e) => setRepairType(e.target.value)}
                            className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                        >
                            {repairOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                    {opt}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Catatan Tindakan Perbaikan *
                        </label>

                        {/* 1-tap quick note templates */}
                        <div className="flex flex-wrap gap-1.5">
                            {QUICK_NOTE_TEMPLATES.map((tpl) => (
                                <button
                                    key={tpl}
                                    type="button"
                                    onClick={() =>
                                        setResolutionNotes((prev) =>
                                            prev.trim() ? `${prev.trim()}. ${tpl}` : tpl
                                        )
                                    }
                                    className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 active:scale-95 hover:bg-slate-200/70 text-left"
                                >
                                    + {tpl}
                                </button>
                            ))}
                        </div>

                        <textarea
                            required
                            rows={3}
                            value={resolutionNotes}
                            onChange={(e) => setResolutionNotes(e.target.value)}
                            placeholder="Ketik tindakan yang dilakukan..."
                            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                    </div>
                </section>

                {/* Spareparts & Emergency Purchase */}
                <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Sparepart / Material (Opsional)
                        </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={() => setActivePicker({ type: "part", idx: "new" })}
                            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 active:scale-[0.98] hover:bg-slate-50"
                        >
                            <Package className="w-4 h-4 text-slate-600 shrink-0" />
                            <span>+ Pilih Gudang</span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                setEmergencyNewItems([
                                    ...emergencyNewItems,
                                    { name: "", unit: "pcs", quantity: 1, unit_price: 0 },
                                ])
                            }
                            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-900 active:scale-[0.98] hover:bg-amber-100"
                        >
                            <ShoppingBag className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>+ Beli Dadakan</span>
                        </button>
                    </div>

                    {parts.map((part, idx) => {
                        const selected = items.find((i) => i.id === part.item_id);
                        const shortfall = selected
                            ? Math.max(0, part.quantity - Math.max(0, selected.stock_quantity))
                            : 0;
                        return (
                            <div
                                key={`${part.item_id}-${idx}`}
                                className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setActivePicker({ type: "part", idx })}
                                        className="text-left flex-1 min-w-0"
                                    >
                                        <div className="text-sm font-semibold text-slate-900 truncate">
                                            {selected?.name || "Pilih barang..."}
                                        </div>
                                        <div className="text-xs text-slate-500">
                                            {selected
                                                ? `Stok gudang: ${selected.stock_quantity} ${selected.unit}`
                                                : "Tap untuk ganti barang"}
                                        </div>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setParts(parts.filter((_, i) => i !== idx))}
                                        className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Thumb-friendly quantity stepper */}
                                <div className="flex items-center justify-between gap-2 pt-1">
                                    <span className="text-xs font-medium text-slate-600">Jumlah dipakai:</span>
                                    <div className="inline-flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next = [...parts];
                                                next[idx] = {
                                                    ...next[idx],
                                                    quantity: Math.max(1, next[idx].quantity - 1),
                                                };
                                                setParts(next);
                                            }}
                                            className="w-10 h-10 rounded-xl border border-slate-300 bg-white flex items-center justify-center text-slate-700 active:scale-95"
                                        >
                                            <Minus className="w-4 h-4" />
                                        </button>
                                        <span className="w-10 text-center text-base font-bold text-slate-900 tabular-nums">
                                            {part.quantity}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next = [...parts];
                                                next[idx] = {
                                                    ...next[idx],
                                                    quantity: next[idx].quantity + 1,
                                                };
                                                setParts(next);
                                            }}
                                            className="w-10 h-10 rounded-xl border border-slate-300 bg-white flex items-center justify-center text-slate-700 active:scale-95"
                                        >
                                            <Plus className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>

                                {shortfall > 0 && (
                                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-1.5">
                                        <div className="text-xs font-semibold text-amber-800">
                                            Stok kurang {shortfall} {selected?.unit} → Otomatis Beli Dadakan
                                        </div>
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            min={0}
                                            placeholder={`Harga beli/unit Rp (default ${selected?.price || 0})`}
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
                                            className="w-full min-h-[42px] rounded-lg border border-amber-300 bg-white px-3 text-base text-slate-900 focus:outline-none"
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {emergencyNewItems.map((newItem, idx) => (
                        <div
                            key={`new-${idx}`}
                            className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2.5"
                        >
                            <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                                <span>Beli Dadakan — Barang Baru</span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setEmergencyNewItems(emergencyNewItems.filter((_, i) => i !== idx))
                                    }
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-700 hover:text-rose-600"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </div>
                            <input
                                placeholder="Nama barang (misal: Terminal T)"
                                value={newItem.name}
                                onChange={(e) => {
                                    const next = [...emergencyNewItems];
                                    next[idx] = { ...next[idx], name: e.target.value };
                                    setEmergencyNewItems(next);
                                }}
                                className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-base text-slate-900 focus:outline-none"
                            />
                            <div className="grid grid-cols-12 gap-2">
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    placeholder="Qty"
                                    value={newItem.quantity}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], quantity: parseInt(e.target.value) || 1 };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-3 min-h-[44px] rounded-xl border border-amber-300 bg-white px-2.5 text-base text-center text-slate-900 focus:outline-none"
                                />
                                <input
                                    placeholder="Satuan"
                                    value={newItem.unit}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], unit: e.target.value };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-4 min-h-[44px] rounded-xl border border-amber-300 bg-white px-2.5 text-base text-slate-900 focus:outline-none"
                                />
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    placeholder="Harga Rp"
                                    value={newItem.unit_price || ""}
                                    onChange={(e) => {
                                        const next = [...emergencyNewItems];
                                        next[idx] = { ...next[idx], unit_price: parseInt(e.target.value) || 0 };
                                        setEmergencyNewItems(next);
                                    }}
                                    className="col-span-5 min-h-[44px] rounded-xl border border-amber-300 bg-white px-2.5 text-base text-slate-900 focus:outline-none"
                                />
                            </div>
                        </div>
                    ))}
                </section>

                {/* Collapsible Related Asset */}
                {assets.length > 0 && (
                    <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
                        <button
                            type="button"
                            onClick={() => setShowAssetSection((v) => !v)}
                            className="w-full px-4 py-3.5 flex items-center justify-between text-left active:bg-slate-50"
                        >
                            <div className="min-w-0">
                                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                    Aset Terkait (Opsional)
                                </div>
                                {selectedAsset && (
                                    <div className="text-sm font-medium text-slate-900 truncate mt-0.5">
                                        {selectedAsset.name} ({selectedAsset.asset_code})
                                    </div>
                                )}
                            </div>
                            {showAssetSection ? (
                                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : (
                                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                        </button>

                        {showAssetSection && (
                            <div className="px-4 pb-4 pt-1 flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setActivePicker({ type: "asset" })}
                                    className="flex-1 min-h-[46px] flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-left text-sm text-slate-900"
                                >
                                    <span className={`truncate ${selectedAsset ? "font-medium" : "text-slate-400"}`}>
                                        {selectedAsset
                                            ? `${selectedAsset.name} (${selectedAsset.asset_code})`
                                            : "Pilih atau cari aset..."}
                                    </span>
                                    <Search className="w-4 h-4 text-slate-400 shrink-0" />
                                </button>
                                {assetId && (
                                    <button
                                        type="button"
                                        onClick={() => setAssetId("")}
                                        className="w-11 h-11 rounded-xl border border-slate-200 flex items-center justify-center text-slate-500 hover:text-rose-600"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        )}
                    </section>
                )}
            </main>

            {/* Sticky Bottom Action Bar */}
            <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="max-w-lg mx-auto space-y-2">
                    {estimatedEmergencyTotal > 0 && (
                        <div className="flex items-center justify-between text-xs text-amber-800 font-semibold px-1">
                            <span>Estimasi Beli Dadakan:</span>
                            <span>Rp{estimatedEmergencyTotal.toLocaleString("id-ID")}</span>
                        </div>
                    )}
                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[50px] rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
                    >
                        {submitting ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                            <Wrench className="w-5 h-5" />
                        )}
                        <span>{submitting ? "Menyimpan..." : "Selesaikan Tiket"}</span>
                    </button>
                </div>
            </div>

            {/* Bottom Sheet Searchable Picker */}
            <BottomSheetPicker
                open={activePicker?.type === "part"}
                title="Pilih Sparepart / Barang Gudang"
                searchPlaceholder="Ketik nama barang..."
                emptyText="Barang tidak ditemukan di gudang."
                selectedValue={
                    activePicker?.type === "part" && typeof activePicker.idx === "number"
                        ? parts[activePicker.idx]?.item_id
                        : undefined
                }
                options={items.map((item) => ({
                    value: item.id,
                    label: item.name,
                    sublabel:
                        item.stock_quantity <= 0
                            ? `Stok: 0 ${item.unit} • Otomatis Beli Dadakan`
                            : `Stok: ${item.stock_quantity} ${item.unit}`,
                    highlightWarn: item.stock_quantity <= 0,
                }))}
                onSelect={(itemId) => {
                    if (activePicker?.type !== "part") return;
                    if (activePicker.idx === "new") {
                        setParts([...parts, { item_id: itemId, quantity: 1 }]);
                    } else {
                        const next = [...parts];
                        next[activePicker.idx] = { ...next[activePicker.idx], item_id: itemId };
                        setParts(next);
                    }
                }}
                onClose={() => setActivePicker(null)}
            />

            <BottomSheetPicker
                open={activePicker?.type === "asset"}
                title="Pilih Aset Terkait"
                searchPlaceholder="Cari nama atau kode aset..."
                emptyText="Aset tidak ditemukan."
                selectedValue={assetId}
                options={assets.map((a) => ({
                    value: a.id,
                    label: `${a.name} (${a.asset_code})`,
                    sublabel: a.locationName || undefined,
                }))}
                onSelect={(val) => setAssetId(val === assetId ? "" : val)}
                onClose={() => setActivePicker(null)}
            />
        </form>
    );
}
