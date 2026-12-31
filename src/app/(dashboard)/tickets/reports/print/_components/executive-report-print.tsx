"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer, FileText, CheckSquare, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ComprehensiveTicketReport } from "../../actions";

type Props = {
    report: ComprehensiveTicketReport;
    preparedBy: string;
};

const CATEGORY_READABLE: Record<string, string> = {
    all: "Semua Kategori Layanan IT",
    hardware: "Perangkat Keras (Hardware)",
    software: "Aplikasi & Sistem (Software)",
    network: "Jaringan & Internet (Network)",
    data: "Data & Database",
};

const CATEGORY_COLORS: Record<string, string> = {
    hardware: "#2563eb",
    software: "#7c3aed",
    network: "#059669",
    data: "#d97706",
    listrik: "#d97706",
    hvac: "#2563eb",
    plumbing: "#0891b2",
    sipil: "#475569",
    gas_medis: "#dc2626",
    sarana_lain: "#059669",
};

const PRIORITY_READABLE: Record<string, { label: string; color: string; bg: string }> = {
    urgent: { label: "Darurat (Maks. 4 Jam)", color: "#dc2626", bg: "#fef2f2" },
    high: { label: "Penting / Tinggi (Maks. 8 Jam)", color: "#ea580c", bg: "#fff7ed" },
    medium: { label: "Normal / Sedang (Maks. 24 Jam)", color: "#ca8a04", bg: "#fefce8" },
    low: { label: "Ringan / Rendah (Maks. 48 Jam)", color: "#2563eb", bg: "#eff6ff" },
};

const STATUS_READABLE: Record<string, string> = {
    draft: "Draf",
    open: "Menunggu Antrean",
    in_progress: "Sedang Ditangani",
    resolved: "Selesai",
    closed: "Ditutup",
};

function formatDateIndo(dateStr: string): string {
    return new Date(`${dateStr}T00:00:00+07:00`).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

function formatDateTimeShort(iso: string): string {
    return new Date(iso).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatCurrency(amount: number): string {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        minimumFractionDigits: 0,
    }).format(amount);
}

function formatDurationReadable(hours: number | null): string {
    if (hours === null || Number.isNaN(hours)) return "Belum ada data selesai";
    if (hours < 1) return `${Math.round(hours * 60)} menit`;
    if (hours < 24) return `${hours.toFixed(1).replace(".", ",")} jam`;
    const days = Math.floor(hours / 24);
    const remHours = Math.round(hours % 24);
    return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
}

export default function ExecutiveReportPrint({ report, preparedBy }: Props) {
    const [includeTicketDetails, setIncludeTicketDetails] = useState(true);

    const { summary, by_category, by_priority, by_technician, by_location, by_asset, parts_usage, daily_trend, tickets } =
        report;

    const isIpsrs = report.unit_scope === "ipsrs";
    const unitTitle = isIpsrs ? "IPSRS (Sarana & Prasarana RS)" : "SIMRS / IT Helpdesk";
    const readableCatMap: Record<string, string> = { ...CATEGORY_READABLE };
    by_category.forEach((c) => {
        readableCatMap[c.category] = c.label;
    });

    const topCategory = [...by_category].sort((a, b) => b.total - a.total)[0];
    const topLocation = by_location[0];
    const topAsset = by_asset[0];
    const maxCategoryTotal = Math.max(1, ...by_category.map((c) => c.total));
    const maxTrendValue = Math.max(1, ...daily_trend.map((d) => Math.max(d.created, d.resolved)));

    const slaEvaluationText =
        summary.sla_compliance_rate === null
            ? "belum memiliki tiket yang dinilai terhadap batas waktu layanan (SLA)"
            : summary.sla_compliance_rate >= 90
              ? `sangat baik dengan tingkat ketepatan waktu mencapai ${summary.sla_compliance_rate}%`
              : summary.sla_compliance_rate >= 75
                ? `cukup baik dengan tingkat ketepatan waktu ${summary.sla_compliance_rate}%`
                : `perlu menjadi perhatian bersama karena tingkat ketepatan waktu baru mencapai ${summary.sla_compliance_rate}%`;

    return (
        <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0 text-slate-900">
            <style jsx global>{`
                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 12mm 14mm;
                    }
                    body {
                        background: #ffffff !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                }
            `}</style>

            {/* Floating Action Bar (hidden when printing) */}
            <div className="max-w-[210mm] mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3 shadow-sm print:hidden">
                <div className="flex items-center gap-2">
                    <Link href="/tickets/reports">
                        <Button variant="outline" size="sm" className="gap-1.5 text-slate-800 border-slate-300 bg-white hover:bg-slate-100">
                            <ArrowLeft className="h-4 w-4" />
                            Kembali ke Laporan
                        </Button>
                    </Link>
                    <button
                        type="button"
                        onClick={() => setIncludeTicketDetails((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                        {includeTicketDetails ? (
                            <CheckSquare className="h-4 w-4 text-blue-600" />
                        ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                        )}
                        Sertakan Lampiran Rincian Tiket ({tickets.length})
                    </button>
                </div>

                <Button
                    onClick={() => window.print()}
                    size="sm"
                    className="gap-2 bg-blue-600 hover:bg-blue-700 text-white"
                >
                    <Printer className="h-4 w-4" />
                    Simpan sebagai PDF / Cetak
                </Button>
            </div>

            {/* A4 Document Canvas */}
            <div className="max-w-[210mm] mx-auto bg-white shadow-md rounded-xl p-8 sm:p-10 print:shadow-none print:rounded-none print:p-0 space-y-6">
                {/* Kop / Document Header */}
                <header className="border-b-2 border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2 text-blue-700 font-semibold text-xs uppercase tracking-wider mb-1">
                            <FileText className="h-4 w-4" />
                            Laporan Eksekutif Layanan {unitTitle} (SI-Mantap)
                        </div>
                        <h1 className="text-2xl font-bold text-slate-900 leading-tight">
                            Laporan Kinerja &amp; Penanganan Kendala {isIpsrs ? "IPSRS" : "IT"}
                        </h1>
                        <p className="text-sm text-slate-600 mt-1">
                            Periode:{" "}
                            <span className="font-semibold text-slate-900">
                                {formatDateIndo(report.filters.startDate)} – {formatDateIndo(report.filters.endDate)}
                            </span>
                        </p>
                    </div>
                    <div className="text-xs text-slate-600 sm:text-right space-y-0.5">
                        <p>
                            Cakupan:{" "}
                            <span className="font-semibold text-slate-900">
                                {readableCatMap[report.filters.category || "all"] || report.filters.category}
                            </span>
                        </p>
                        <p>Dicetak pada: {formatDateTimeShort(new Date().toISOString())} WIB</p>
                    </div>
                </header>

                {/* 1. Ringkasan Eksekutif (Narasi Bahasa Atasan) */}
                <section className="space-y-3">
                    <h2 className="text-base font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">
                        1. Ringkasan Eksekutif
                    </h2>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm leading-relaxed text-slate-700 space-y-2">
                        <p>
                            Selama periode{" "}
                            <strong>
                                {formatDateIndo(report.filters.startDate)} hingga {formatDateIndo(report.filters.endDate)}
                            </strong>
                            , Unit IT Helpdesk menerima sebanyak <strong>{summary.total_tickets} laporan kendala</strong>.
                            Dari seluruh laporan tersebut, sebanyak{" "}
                            <strong>
                                {summary.completed_count} laporan ({summary.completion_rate}%)
                            </strong>{" "}
                            telah selesai ditangani, sedangkan{" "}
                            <strong>{summary.active_count} laporan</strong> masih dalam proses penanganan atau menunggu antrean.
                        </p>
                        <p>
                            Secara keseluruhan, kinerja kecepatan respons tim dinilai{" "}
                            <strong>{slaEvaluationText}</strong> dengan rata-rata waktu penyelesaian{" "}
                            <strong>{formatDurationReadable(summary.avg_resolution_hours)}</strong> per laporan.
                            {topCategory && topCategory.total > 0 && (
                                <>
                                    {" "}
                                    Kendala terbanyak berasal dari kategori <strong>{topCategory.label}</strong> sebanyak{" "}
                                    <strong>{topCategory.total} laporan</strong>.
                                </>
                            )}
                            {topLocation && topLocation.total > 0 && (
                                <>
                                    {" "}
                                    Unit/ruangan yang paling sering membutuhkan dukungan IT adalah{" "}
                                    <strong>{topLocation.location_name}</strong> ({topLocation.total} laporan).
                                </>
                            )}
                            {summary.total_parts_cost > 0 && (
                                <>
                                    {" "}
                                    Total pemakaian komponen/sparepart pendukung perbaikan berjumlah{" "}
                                    <strong>{summary.total_parts_quantity} item</strong> dengan nilai estimasi{" "}
                                    <strong>{formatCurrency(summary.total_parts_cost)}</strong>.
                                </>
                            )}
                        </p>
                    </div>

                    {/* 4 KPI Cards */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                        <div className="border border-slate-200 rounded-lg p-3 bg-white">
                            <p className="text-[11px] font-medium text-slate-500 uppercase">Total Laporan Masuk</p>
                            <p className="text-2xl font-bold text-slate-900 mt-0.5">{summary.total_tickets}</p>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                                {summary.active_count} masih berjalan
                            </p>
                        </div>
                        <div className="border border-emerald-200 rounded-lg p-3 bg-emerald-50/50">
                            <p className="text-[11px] font-medium text-emerald-700 uppercase">Tingkat Penyelesaian</p>
                            <p className="text-2xl font-bold text-emerald-700 mt-0.5">{summary.completion_rate}%</p>
                            <p className="text-[11px] text-emerald-800 mt-0.5">
                                {summary.completed_count} laporan selesai
                            </p>
                        </div>
                        <div className="border border-blue-200 rounded-lg p-3 bg-blue-50/50">
                            <p className="text-[11px] font-medium text-blue-700 uppercase">Ketepatan Waktu (SLA)</p>
                            <p className="text-2xl font-bold text-blue-700 mt-0.5">
                                {summary.sla_compliance_rate !== null ? `${summary.sla_compliance_rate}%` : "-"}
                            </p>
                            <p className="text-[11px] text-blue-800 mt-0.5">
                                {summary.sla_on_time} tepat waktu • {summary.sla_breached} lewat batas
                            </p>
                        </div>
                        <div className="border border-amber-200 rounded-lg p-3 bg-amber-50/50">
                            <p className="text-[11px] font-medium text-amber-800 uppercase">Rata-rata Selesai</p>
                            <p className="text-lg font-bold text-amber-900 mt-1">
                                {formatDurationReadable(summary.avg_resolution_hours)}
                            </p>
                            <p className="text-[11px] text-amber-800 mt-0.5">
                                Biaya part: {formatCurrency(summary.total_parts_cost)}
                            </p>
                        </div>
                    </div>
                </section>

                {/* 2. Visualisasi Grafik */}
                <section className="space-y-4 break-inside-avoid">
                    <h2 className="text-base font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">
                        2. Gambaran Visual Jenis Kendala &amp; Tren Harian
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Grafik Proporsi per Kategori */}
                        <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900">
                                    Jumlah Laporan Berdasarkan Jenis Masalah
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Perbandingan total laporan masuk vs yang sudah selesai
                                </p>
                            </div>
                            <div className="space-y-3">
                                {by_category.map((cat) => {
                                    const widthPct = Math.round((cat.total / maxCategoryTotal) * 100);
                                    const doneCount = cat.resolved + cat.closed;
                                    const color = CATEGORY_COLORS[cat.category] || "#334155";
                                    return (
                                        <div key={cat.category} className="space-y-1">
                                            <div className="flex justify-between text-xs">
                                                <span className="font-medium text-slate-800">{cat.label}</span>
                                                <span className="text-slate-600">
                                                    <strong>{cat.total}</strong> laporan ({doneCount} selesai • {cat.completion_rate}%)
                                                </span>
                                            </div>
                                            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                                                <div
                                                    className="h-full rounded-full"
                                                    style={{
                                                        width: `${cat.total > 0 ? Math.max(4, widthPct) : 0}%`,
                                                        backgroundColor: color,
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Grafik Distribusi Prioritas */}
                        <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                            <div>
                                <h3 className="text-sm font-semibold text-slate-900">
                                    Tingkat Urgensi &amp; Ketepatan Target Layanan
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Kesesuaian penyelesaian terhadap target batas waktu (SLA)
                                </p>
                            </div>
                            <div className="space-y-2.5">
                                {by_priority.map((p) => {
                                    const info = PRIORITY_READABLE[p.priority] || {
                                        label: p.label,
                                        color: "#475569",
                                        bg: "#f8fafc",
                                    };
                                    const slaPct =
                                        p.sla_checked > 0 ? Math.round((p.sla_on_time / p.sla_checked) * 100) : null;
                                    return (
                                        <div
                                            key={p.priority}
                                            className="flex items-center justify-between rounded-md px-3 py-2 border border-slate-100"
                                            style={{ backgroundColor: info.bg }}
                                        >
                                            <div>
                                                <p className="text-xs font-semibold" style={{ color: info.color }}>
                                                    {info.label}
                                                </p>
                                                <p className="text-[11px] text-slate-600">
                                                    {slaPct !== null
                                                        ? `Tepat waktu: ${slaPct}% (${p.sla_on_time} dari ${p.sla_checked})`
                                                        : "Belum ada tiket selesai/lewat batas"}
                                                </p>
                                            </div>
                                            <span className="text-base font-bold text-slate-900">{p.count}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* SVG Vector Daily Trend Chart */}
                    {daily_trend.length > 0 && daily_trend.length <= 62 && (
                        <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <div>
                                    <h3 className="text-sm font-semibold text-slate-900">
                                        Grafik Harian Laporan Masuk vs Diselesaikan
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        Batang biru menunjukkan laporan masuk, batang hijau menunjukkan laporan selesai
                                    </p>
                                </div>
                                <div className="flex items-center gap-4 text-xs">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="w-3 h-3 rounded-xs bg-blue-600 inline-block" /> Laporan Masuk
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="w-3 h-3 rounded-xs bg-emerald-500 inline-block" /> Selesai
                                    </span>
                                </div>
                            </div>

                            <div className="w-full overflow-hidden">
                                <svg
                                    viewBox="0 0 720 175"
                                    className="w-full h-40"
                                    role="img"
                                    aria-label="Grafik tren harian tiket masuk dan selesai"
                                >
                                    {/* Horizontal guide lines */}
                                    {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                                        const y = 140 - ratio * 115;
                                        const labelVal = Math.round(ratio * maxTrendValue);
                                        return (
                                            <g key={idx}>
                                                <line
                                                    x1="32"
                                                    y1={y}
                                                    x2="710"
                                                    y2={y}
                                                    stroke="#e2e8f0"
                                                    strokeWidth="1"
                                                />
                                                <text x="26" y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                                                    {labelVal}
                                                </text>
                                            </g>
                                        );
                                    })}

                                    {daily_trend.map((pt, i) => {
                                        const slotWidth = (710 - 38) / daily_trend.length;
                                        const barW = Math.max(2, Math.min(10, slotWidth * 0.34));
                                        const xCenter = 38 + i * slotWidth + slotWidth / 2;
                                        const hCreated = (pt.created / maxTrendValue) * 115;
                                        const hResolved = (pt.resolved / maxTrendValue) * 115;
                                        const showLabel =
                                            daily_trend.length <= 16 ||
                                            i === 0 ||
                                            i === daily_trend.length - 1 ||
                                            i % Math.ceil(daily_trend.length / 10) === 0;

                                        return (
                                            <g key={pt.date}>
                                                <rect
                                                    x={xCenter - barW - 0.5}
                                                    y={140 - hCreated}
                                                    width={barW}
                                                    height={Math.max(pt.created > 0 ? 2 : 0, hCreated)}
                                                    rx="1.5"
                                                    fill="#2563eb"
                                                />
                                                <rect
                                                    x={xCenter + 0.5}
                                                    y={140 - hResolved}
                                                    width={barW}
                                                    height={Math.max(pt.resolved > 0 ? 2 : 0, hResolved)}
                                                    rx="1.5"
                                                    fill="#10b981"
                                                />
                                                {showLabel && (
                                                    <text
                                                        x={xCenter}
                                                        y="156"
                                                        textAnchor="middle"
                                                        fontSize="8.5"
                                                        fill="#475569"
                                                    >
                                                        {pt.label}
                                                    </text>
                                                )}
                                            </g>
                                        );
                                    })}
                                </svg>
                            </div>
                        </div>
                    )}
                </section>

                {/* 3. Kinerja Tim IT, Unit Terbanyak & Perangkat Bermasalah */}
                <section className="space-y-4">
                    <h2 className="text-base font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">
                        3. Kinerja Tim IT, Unit Pelapor &amp; Aset Bermasalah
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Kinerja Teknisi */}
                        <div className="border border-slate-200 rounded-lg p-3.5 break-inside-avoid">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
                                Kinerja Penanganan Tim IT
                            </h3>
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="border-b border-slate-200 text-slate-500">
                                        <th className="text-left py-1.5">Nama Teknisi</th>
                                        <th className="text-right py-1.5">Tugas</th>
                                        <th className="text-right py-1.5">Selesai</th>
                                        <th className="text-right py-1.5">Rata-rata</th>
                                        <th className="text-right py-1.5">SLA</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {by_technician.map((t) => (
                                        <tr key={t.id} className="border-b border-slate-100 last:border-0">
                                            <td className="py-1.5 font-medium text-slate-800">{t.name}</td>
                                            <td className="py-1.5 text-right">{t.total_assigned}</td>
                                            <td className="py-1.5 text-right text-emerald-700 font-medium">{t.completed}</td>
                                            <td className="py-1.5 text-right text-slate-600">
                                                {t.avg_resolution_hours !== null ? formatDurationReadable(t.avg_resolution_hours) : "-"}
                                            </td>
                                            <td className="py-1.5 text-right font-semibold">
                                                {t.sla_compliance_rate !== null ? `${t.sla_compliance_rate}%` : "-"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Top Unit/Lokasi */}
                        <div className="border border-slate-200 rounded-lg p-3.5 break-inside-avoid">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
                                Unit / Ruangan dengan Laporan Terbanyak
                            </h3>
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="border-b border-slate-200 text-slate-500">
                                        <th className="text-left py-1.5">Unit / Lokasi</th>
                                        <th className="text-right py-1.5">Total</th>
                                        <th className="text-right py-1.5">Selesai</th>
                                        <th className="text-right py-1.5">Proses</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {by_location.slice(0, 8).map((loc) => (
                                        <tr key={loc.location_id} className="border-b border-slate-100 last:border-0">
                                            <td className="py-1.5 font-medium text-slate-800">{loc.location_name}</td>
                                            <td className="py-1.5 text-right font-semibold">{loc.total}</td>
                                            <td className="py-1.5 text-right text-emerald-700">{loc.completed}</td>
                                            <td className="py-1.5 text-right text-amber-700">{loc.active}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Top Aset & Sparepart */}
                    {(by_asset.length > 0 || parts_usage.length > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {by_asset.length > 0 && (
                                <div className="border border-slate-200 rounded-lg p-3.5 break-inside-avoid">
                                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-1">
                                        Perangkat / Aset Paling Sering Bermasalah
                                    </h3>
                                    {topAsset && (
                                        <p className="text-[11px] text-slate-500 mb-2">
                                            Perhatian khusus: <strong>{topAsset.asset_name}</strong> ({topAsset.total_tickets}x laporan)
                                        </p>
                                    )}
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr className="border-b border-slate-200 text-slate-500">
                                                <th className="text-left py-1.5">Perangkat</th>
                                                <th className="text-left py-1.5">Lokasi</th>
                                                <th className="text-right py-1.5">Laporan</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {by_asset.slice(0, 6).map((a) => (
                                                <tr key={a.asset_id} className="border-b border-slate-100 last:border-0">
                                                    <td className="py-1.5">
                                                        <p className="font-medium text-slate-800">{a.asset_name}</p>
                                                        <p className="text-[10px] text-slate-500">{a.asset_code}</p>
                                                    </td>
                                                    <td className="py-1.5 text-slate-600">{a.location_name}</td>
                                                    <td className="py-1.5 text-right font-semibold">{a.total_tickets}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {parts_usage.length > 0 && (
                                <div className="border border-slate-200 rounded-lg p-3.5 break-inside-avoid">
                                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
                                        Pemakaian Komponen / Sparepart Pengganti
                                    </h3>
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr className="border-b border-slate-200 text-slate-500">
                                                <th className="text-left py-1.5">Nama Barang</th>
                                                <th className="text-right py-1.5">Qty</th>
                                                <th className="text-right py-1.5">Estimasi Biaya</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {parts_usage.slice(0, 8).map((p) => (
                                                <tr key={p.item_id} className="border-b border-slate-100 last:border-0">
                                                    <td className="py-1.5 font-medium text-slate-800">{p.name}</td>
                                                    <td className="py-1.5 text-right">
                                                        {p.total_quantity} {p.unit}
                                                    </td>
                                                    <td className="py-1.5 text-right font-semibold">
                                                        {formatCurrency(p.total_cost)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* 4. Lampiran Rincian Tiket */}
                {includeTicketDetails && tickets.length > 0 && (
                    <section className="space-y-3">
                        <h2 className="text-base font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">
                            4. Lampiran Daftar Laporan Kendala ({tickets.length} Tiket)
                        </h2>
                        <table className="w-full text-[11px] border-collapse border border-slate-200">
                            <thead>
                                <tr className="bg-slate-100 text-slate-700">
                                    <th className="border border-slate-200 p-1.5 text-left w-8">No</th>
                                    <th className="border border-slate-200 p-1.5 text-left w-24">Tanggal</th>
                                    <th className="border border-slate-200 p-1.5 text-left">Ringkasan Kendala &amp; Solusi</th>
                                    <th className="border border-slate-200 p-1.5 text-left w-32">Pelapor &amp; Unit</th>
                                    <th className="border border-slate-200 p-1.5 text-left w-24">Teknisi</th>
                                    <th className="border border-slate-200 p-1.5 text-left w-24">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {tickets.map((t, idx) => (
                                    <tr key={t.id} className="align-top break-inside-avoid">
                                        <td className="border border-slate-200 p-1.5 text-slate-600">{idx + 1}</td>
                                        <td className="border border-slate-200 p-1.5 whitespace-nowrap">
                                            <p className="font-mono font-semibold text-slate-800">{t.short_code}</p>
                                            <p className="text-[10px] text-slate-500">
                                                {new Date(t.created_at).toLocaleDateString("id-ID", {
                                                    timeZone: "Asia/Jakarta",
                                                    day: "2-digit",
                                                    month: "short",
                                                })}
                                            </p>
                                        </td>
                                        <td className="border border-slate-200 p-1.5">
                                            <p className="font-semibold text-slate-900">{t.title}</p>
                                            {t.asset_name && (
                                                <p className="text-[10px] text-blue-700">
                                                    Perangkat: {t.asset_name} ({t.asset_code})
                                                </p>
                                            )}
                                            {t.resolution_notes && (
                                                <p className="text-[10px] text-slate-600 mt-0.5">
                                                    Tindakan: {t.resolution_notes}
                                                </p>
                                            )}
                                        </td>
                                        <td className="border border-slate-200 p-1.5">
                                            <p className="font-medium text-slate-800">{t.requester_name}</p>
                                            <p className="text-[10px] text-slate-500">{t.location_name}</p>
                                        </td>
                                        <td className="border border-slate-200 p-1.5 text-slate-700">
                                            {t.assignee_name}
                                        </td>
                                        <td className="border border-slate-200 p-1.5">
                                            <p className="font-medium text-slate-800">
                                                {STATUS_READABLE[t.status] || t.status}
                                            </p>
                                            {t.resolution_hours !== null && (
                                                <p className="text-[10px] text-slate-500">
                                                    {formatDurationReadable(t.resolution_hours)}
                                                </p>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                )}

                {/* Blok Tanda Tangan / Pengesahan */}
                <footer className="pt-6 border-t border-slate-200 break-inside-avoid">
                    <div className="grid grid-cols-2 gap-8 text-center text-xs text-slate-700 pt-2">
                        <div>
                            <p>Mengetahui,</p>
                            <p className="font-semibold text-slate-900 mt-0.5">Pimpinan / Atasan Langsung</p>
                            <div className="h-16" />
                            <p className="border-t border-slate-400 w-48 mx-auto pt-1 text-slate-500">
                                ( _________________________ )
                            </p>
                        </div>
                        <div>
                            <p>Disusun oleh,</p>
                            <p className="font-semibold text-slate-900 mt-0.5">Unit IT Helpdesk</p>
                            <div className="h-16" />
                            <p className="border-t border-slate-400 w-48 mx-auto pt-1 font-semibold text-slate-900">
                                {preparedBy}
                            </p>
                        </div>
                    </div>
                </footer>
            </div>
        </div>
    );
}
