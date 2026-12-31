"use client";

import { useState, useEffect, useTransition, useMemo } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
    ArrowLeft,
    BarChart3,
    Calendar,
    CheckCircle2,
    Clock,
    FileSpreadsheet,
    Filter,
    Loader2,
    Package,
    Printer,
    Search,
    ShieldCheck,
    Ticket as TicketIcon,
    Users,
    Wrench,
} from "lucide-react";
import {
    Area,
    AreaChart,
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import {
    ComprehensiveTicketReport,
    getComprehensiveTicketReport,
    getTicketReportFilterOptions,
} from "../actions";
import { useTicketCategories } from "@/hooks/api/use-ticket-categories";
import { useUnitScope } from "@/hooks/use-unit-scope";
import { UNIT_META } from "@/lib/unit-scope";

const categoryLabels: Record<string, string> = {
    hardware: "Hardware",
    software: "Software",
    network: "Network",
    data: "Data",
};

const priorityLabels: Record<string, string> = {
    urgent: "Urgent",
    high: "Tinggi",
    medium: "Sedang",
    low: "Rendah",
};

const priorityColors: Record<string, string> = {
    urgent: "bg-red-500/10 text-red-600 border-red-500/20",
    high: "bg-orange-500/10 text-orange-600 border-orange-500/20",
    medium: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
    low: "bg-blue-500/10 text-blue-600 border-blue-500/20",
};

const statusLabels: Record<string, string> = {
    draft: "Draf",
    open: "Menunggu",
    in_progress: "Diproses",
    resolved: "Selesai",
    closed: "Ditutup",
};

const statusColors: Record<string, string> = {
    draft: "bg-gray-500/10 text-gray-600",
    open: "bg-yellow-500/10 text-yellow-600",
    in_progress: "bg-blue-500/10 text-blue-600",
    resolved: "bg-green-500/10 text-green-600",
    closed: "bg-gray-500/10 text-gray-500",
};

const slaBadgeColors: Record<string, string> = {
    on_time: "bg-green-500/10 text-green-600 border-green-500/20",
    breached: "bg-red-500/10 text-red-600 border-red-500/20",
    in_progress: "bg-blue-500/10 text-blue-600 border-blue-500/20",
};

const slaLabels: Record<string, string> = {
    on_time: "Memenuhi SLA",
    breached: "Melewati SLA",
    in_progress: "Dalam Proses",
};

function formatCurrency(amount: number): string {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        minimumFractionDigits: 0,
    }).format(amount);
}

function formatDuration(hours: number | null): string {
    if (hours === null || Number.isNaN(hours)) return "-";
    if (hours < 1) {
        return `${Math.round(hours * 60)} menit`;
    }
    if (hours < 24) {
        return `${hours.toFixed(1)} jam`;
    }
    const days = Math.floor(hours / 24);
    const remHours = Math.round(hours % 24);
    return remHours > 0 ? `${days} hr ${remHours} jam` : `${days} hari`;
}

function formatDateTime(iso: string | null): string {
    if (!iso) return "-";
    return new Date(iso).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function toWibDateInput(date: Date): string {
    return date.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

function getCurrentMonthRange() {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
        startDate: toWibDateInput(first),
        endDate: toWibDateInput(last),
    };
}

export default function TicketReportsClient() {
    const { unitScope } = useUnitScope();
    const { data: dynamicCategories } = useTicketCategories({ includeInactive: true });
    const dynamicCategoryLabels = useMemo(() => {
        const map: Record<string, string> = { ...categoryLabels };
        for (const c of dynamicCategories || []) {
            map[c.slug] = c.name;
        }
        return map;
    }, [dynamicCategories]);

    const defaultRange = getCurrentMonthRange();
    const [startDate, setStartDate] = useState(defaultRange.startDate);
    const [endDate, setEndDate] = useState(defaultRange.endDate);
    const [category, setCategory] = useState("all");
    const [status, setStatus] = useState("all");
    const [priority, setPriority] = useState("all");
    const [technicianId, setTechnicianId] = useState("all");
    const [locationId, setLocationId] = useState("all");

    const [filterOptions, setFilterOptions] = useState<{
        technicians: Array<{ id: string; name: string }>;
        locations: Array<{ id: string; name: string }>;
    }>({ technicians: [], locations: [] });

    const [report, setReport] = useState<ComprehensiveTicketReport | null>(null);
    const [isInitialLoad, setIsInitialLoad] = useState(true);
    const [isPending, startTransition] = useTransition();

    const [detailSearch, setDetailSearch] = useState("");
    const [detailPage, setDetailPage] = useState(1);
    const detailPageSize = 20;

    const loadReport = (override?: Partial<{
        startDate: string;
        endDate: string;
        category: string;
        status: string;
        priority: string;
        technicianId: string;
        locationId: string;
    }>) => {
        const params = {
            startDate: override?.startDate ?? startDate,
            endDate: override?.endDate ?? endDate,
            category: override?.category ?? category,
            status: override?.status ?? status,
            priority: override?.priority ?? priority,
            technicianId: override?.technicianId ?? technicianId,
            locationId: override?.locationId ?? locationId,
        };

        if (params.startDate > params.endDate) {
            toast.error("Tanggal mulai tidak boleh melebihi tanggal akhir.");
            return;
        }

        startTransition(async () => {
            try {
                const data = await getComprehensiveTicketReport(params);
                setReport(data);
                setDetailPage(1);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Gagal memuat laporan tiket");
            } finally {
                setIsInitialLoad(false);
            }
        });
    };

    useEffect(() => {
        getTicketReportFilterOptions().then(setFilterOptions).catch(() => {});
        loadReport();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [unitScope]);

    const applyDatePreset = (preset: "today" | "7d" | "month" | "last_month" | "quarter" | "year") => {
        const now = new Date();
        let s = new Date(now);
        let e = new Date(now);

        if (preset === "today") {
            s = now;
            e = now;
        } else if (preset === "7d") {
            s = new Date(now.getTime() - 6 * 86400000);
            e = now;
        } else if (preset === "month") {
            s = new Date(now.getFullYear(), now.getMonth(), 1);
            e = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        } else if (preset === "last_month") {
            s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            e = new Date(now.getFullYear(), now.getMonth(), 0);
        } else if (preset === "quarter") {
            const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
            s = new Date(now.getFullYear(), qStartMonth, 1);
            e = new Date(now.getFullYear(), qStartMonth + 3, 0);
        } else if (preset === "year") {
            s = new Date(now.getFullYear(), 0, 1);
            e = new Date(now.getFullYear(), 11, 31);
        }

        const nextStart = toWibDateInput(s);
        const nextEnd = toWibDateInput(e);
        setStartDate(nextStart);
        setEndDate(nextEnd);
        loadReport({ startDate: nextStart, endDate: nextEnd });
    };

    const filteredDetailTickets = useMemo(() => {
        if (!report) return [];
        const q = detailSearch.trim().toLowerCase();
        if (!q) return report.tickets;
        return report.tickets.filter(
            (t) =>
                t.short_code.toLowerCase().includes(q) ||
                t.title.toLowerCase().includes(q) ||
                t.requester_name.toLowerCase().includes(q) ||
                t.assignee_name.toLowerCase().includes(q) ||
                t.location_name.toLowerCase().includes(q) ||
                (t.asset_name || "").toLowerCase().includes(q) ||
                (t.asset_code || "").toLowerCase().includes(q)
        );
    }, [report, detailSearch]);

    const totalDetailPages = Math.max(1, Math.ceil(filteredDetailTickets.length / detailPageSize));
    const pagedDetailTickets = filteredDetailTickets.slice(
        (detailPage - 1) * detailPageSize,
        detailPage * detailPageSize
    );

    const handleExportExcel = () => {
        if (!report) return;

        const categoryText = category === "all" ? "Semua Kategori" : dynamicCategoryLabels[category] || category;
        const selectedLocName =
            locationId === "all"
                ? "Semua Lokasi"
                : filterOptions.locations.find((l) => l.id === locationId)?.name || locationId;
        const selectedTechName =
            technicianId === "all"
                ? "Semua Teknisi"
                : filterOptions.technicians.find((t) => t.id === technicianId)?.name || technicianId;

        // Sheet 1: Ringkasan Eksekutif
        const sheetSummary = XLSX.utils.json_to_sheet([
            { Keterangan: "Periode Laporan", Nilai: `${report.filters.startDate} s/d ${report.filters.endDate}` },
            { Keterangan: "Filter Kategori", Nilai: categoryText },
            { Keterangan: "Filter Status", Nilai: status === "all" ? "Semua Status" : statusLabels[status] || status },
            { Keterangan: "Filter Prioritas", Nilai: priority === "all" ? "Semua Prioritas" : priorityLabels[priority] || priority },
            { Keterangan: "Filter Teknisi", Nilai: selectedTechName },
            { Keterangan: "Filter Lokasi", Nilai: selectedLocName },
            { Keterangan: "Tanggal Tarik Laporan", Nilai: formatDateTime(new Date().toISOString()) },
            { Keterangan: "", Nilai: "" },
            { Keterangan: "Total Tiket Masuk", Nilai: report.summary.total_tickets },
            { Keterangan: "Menunggu (Open)", Nilai: report.summary.open_count },
            { Keterangan: "Diproses (In Progress)", Nilai: report.summary.in_progress_count },
            { Keterangan: "Selesai (Resolved)", Nilai: report.summary.resolved_count },
            { Keterangan: "Ditutup (Closed)", Nilai: report.summary.closed_count },
            { Keterangan: "Tingkat Penyelesaian (%)", Nilai: `${report.summary.completion_rate}%` },
            { Keterangan: "Rata-rata Waktu Penyelesaian", Nilai: formatDuration(report.summary.avg_resolution_hours) },
            { Keterangan: "Memenuhi SLA", Nilai: report.summary.sla_on_time },
            { Keterangan: "Melewati SLA", Nilai: report.summary.sla_breached },
            {
                Keterangan: "Kepatuhan SLA (%)",
                Nilai: report.summary.sla_compliance_rate !== null ? `${report.summary.sla_compliance_rate}%` : "-",
            },
            { Keterangan: "Total Item Sparepart/ATK Terpakai", Nilai: report.summary.total_parts_quantity },
            { Keterangan: "Total Estimasi Biaya Sparepart", Nilai: report.summary.total_parts_cost },
        ]);
        sheetSummary["!cols"] = [{ wch: 36 }, { wch: 40 }];

        // Sheet 2: Rekap per Kategori
        const sheetCategory = XLSX.utils.json_to_sheet(
            report.by_category.map((c, i) => ({
                No: i + 1,
                Kategori: c.label,
                "Total Tiket": c.total,
                Menunggu: c.open,
                Diproses: c.in_progress,
                Selesai: c.resolved,
                Ditutup: c.closed,
                "Penyelesaian (%)": `${c.completion_rate}%`,
                "Rata-rata Penanganan": formatDuration(c.avg_resolution_hours),
                "Memenuhi SLA": c.sla_compliant,
                "Total Dinilai SLA": c.sla_checked,
                "Kepatuhan SLA (%)": c.sla_compliance_rate !== null ? `${c.sla_compliance_rate}%` : "-",
                "Biaya Sparepart (Rp)": c.parts_cost,
            }))
        );
        sheetCategory["!cols"] = [
            { wch: 5 }, { wch: 22 }, { wch: 12 }, { wch: 10 }, { wch: 10 },
            { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 20 }, { wch: 14 },
            { wch: 16 }, { wch: 16 }, { wch: 20 },
        ];

        // Sheet 3: Performa Teknisi
        const sheetTech = XLSX.utils.json_to_sheet(
            report.by_technician.map((t, i) => ({
                No: i + 1,
                "Nama Teknisi": t.name,
                "Total Ditugaskan": t.total_assigned,
                "Selesai / Ditutup": t.completed,
                "Masih Aktif": t.active,
                "Rata-rata Penanganan": formatDuration(t.avg_resolution_hours),
                "Memenuhi SLA": t.sla_compliant,
                "Total Dinilai SLA": t.sla_checked,
                "Kepatuhan SLA (%)": t.sla_compliance_rate !== null ? `${t.sla_compliance_rate}%` : "-",
            }))
        );
        sheetTech["!cols"] = [
            { wch: 5 }, { wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 12 },
            { wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 16 },
        ];

        // Sheet 4: Rekap Lokasi & Aset
        const locRows = report.by_location.map((l, i) => ({
            Tipe: "Lokasi / Unit",
            No: i + 1,
            "Nama Lokasi / Aset": l.location_name,
            "Kode Aset": "-",
            "Total Tiket": l.total,
            Selesai: l.completed,
            Aktif: l.active,
            "Biaya Sparepart (Rp)": "-",
        }));
        const assetRows = report.by_asset.map((a, i) => ({
            Tipe: "Aset Bermasalah",
            No: i + 1,
            "Nama Lokasi / Aset": `${a.asset_name} (${a.location_name})`,
            "Kode Aset": a.asset_code,
            "Total Tiket": a.total_tickets,
            Selesai: a.total_tickets - a.open_tickets,
            Aktif: a.open_tickets,
            "Biaya Sparepart (Rp)": a.parts_cost,
        }));
        const sheetLocAsset = XLSX.utils.json_to_sheet([...locRows, ...assetRows]);
        sheetLocAsset["!cols"] = [
            { wch: 18 }, { wch: 6 }, { wch: 40 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 20 },
        ];

        // Sheet 5: Pemakaian Sparepart / ATK
        const sheetParts = XLSX.utils.json_to_sheet(
            report.parts_usage.length > 0
                ? report.parts_usage.map((p, i) => ({
                      No: i + 1,
                      "Nama Barang / Sparepart": p.name,
                      Satuan: p.unit,
                      "Jumlah Tiket": p.ticket_count,
                      "Total Qty Terpakai": p.total_quantity,
                      "Harga Satuan (Rp)": p.unit_price,
                      "Total Biaya (Rp)": p.total_cost,
                  }))
                : [{ Keterangan: "Tidak ada pemakaian sparepart/ATK pada rentang filter ini." }]
        );
        sheetParts["!cols"] = [{ wch: 5 }, { wch: 35 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 20 }];

        // Sheet 6: Detail Lengkap Tiket
        const sheetTickets = XLSX.utils.json_to_sheet(
            report.tickets.map((t, i) => ({
                No: i + 1,
                "ID Tiket": t.short_code,
                "Waktu Dibuat": formatDateTime(t.created_at),
                "Waktu Selesai": formatDateTime(t.resolved_at),
                Kategori: dynamicCategoryLabels[t.category] || t.category,
                Prioritas: priorityLabels[t.priority] || t.priority,
                Status: statusLabels[t.status] || t.status,
                Judul: t.title,
                Deskripsi: t.description || "-",
                "Pelapor / Pemohon": t.requester_name,
                "Pembuat Tiket": t.creator_name,
                "Lokasi / Unit": t.location_name,
                "Kode Aset": t.asset_code || "-",
                "Nama Aset": t.asset_name || "-",
                Teknisi: t.assignee_name,
                "Diselesaikan Oleh": t.resolver_name,
                "Durasi Penanganan (Jam)":
                    t.resolution_hours !== null ? Number(t.resolution_hours.toFixed(2)) : "-",
                "Target SLA (Jam)": t.sla_target_hours,
                "Status SLA": slaLabels[t.sla_status],
                "Catatan Penyelesaian": t.resolution_notes || "-",
                "Sparepart Terpakai": t.parts_summary,
                "Biaya Sparepart (Rp)": t.parts_cost,
            }))
        );
        sheetTickets["!cols"] = [
            { wch: 5 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 12 },
            { wch: 10 }, { wch: 12 }, { wch: 36 }, { wch: 45 }, { wch: 24 },
            { wch: 24 }, { wch: 24 }, { wch: 16 }, { wch: 28 }, { wch: 24 },
            { wch: 24 }, { wch: 20 }, { wch: 15 }, { wch: 16 }, { wch: 38 },
            { wch: 35 }, { wch: 20 },
        ];

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, sheetSummary, "Ringkasan");
        XLSX.utils.book_append_sheet(wb, sheetCategory, "Rekap Kategori");
        XLSX.utils.book_append_sheet(wb, sheetTech, "Performa Teknisi");
        XLSX.utils.book_append_sheet(wb, sheetLocAsset, "Lokasi & Aset");
        XLSX.utils.book_append_sheet(wb, sheetParts, "Sparepart Terpakai");
        XLSX.utils.book_append_sheet(wb, sheetTickets, "Detail Tiket");

        const catSlug = category === "all" ? "semua-kategori" : category;
        const filename = `Laporan_Tiket_${catSlug}_${report.filters.startDate}_sd_${report.filters.endDate}.xlsx`;
        XLSX.writeFile(wb, filename);
        toast.success(`Berhasil mengekspor laporan lengkap (${report.tickets.length} tiket)`);
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <Link href="/tickets">
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                                <ArrowLeft className="h-4 w-4" />
                            </Button>
                        </Link>
                        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                            <BarChart3 className="h-6 w-6 text-primary" />
                            Laporan Lengkap Tiket ({UNIT_META[unitScope].shortLabel})
                        </h1>
                    </div>
                    <p className="text-sm text-muted-foreground pl-10">
                        Analisis komprehensif tiket, kepatuhan SLA, performa teknisi, lokasi, aset, &amp; pemakaian sparepart berdasarkan rentang waktu dan kategori.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Link
                        href={`/tickets/reports/print?${new URLSearchParams({
                            startDate,
                            endDate,
                            category,
                            status,
                            priority,
                            technicianId,
                            locationId,
                        }).toString()}`}
                    >
                        <Button
                            variant="outline"
                            disabled={!report || isPending}
                            className="gap-2"
                        >
                            <Printer className="h-4 w-4" />
                            Laporan PDF (Format Atasan)
                        </Button>
                    </Link>
                    <Button
                        onClick={handleExportExcel}
                        disabled={!report || isPending}
                        className="gap-2"
                    >
                        <FileSpreadsheet className="h-4 w-4" />
                        Export Excel Lengkap (6 Sheet)
                    </Button>
                </div>
            </div>

            {/* Print Header */}
            {report && (
                <div className="hidden print:block border-b pb-4 mb-4">
                    <h1 className="text-xl font-bold">LAPORAN LENGKAP TIKET IT HELPDESK (SI-MANTAP)</h1>
                    <p className="text-sm text-gray-600">
                        Periode: {report.filters.startDate} s/d {report.filters.endDate} | Kategori:{" "}
                        {category === "all" ? "Semua Kategori" : categoryLabels[category] || category} | Total:{" "}
                        {report.summary.total_tickets} tiket
                    </p>
                </div>
            )}

            {/* Filter Card */}
            <Card className="print:hidden">
                <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <CardTitle className="text-base flex items-center gap-2">
                            <Filter className="h-4 w-4 text-primary" />
                            Filter Rentang Waktu &amp; Kategori
                        </CardTitle>
                        <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("today")}>
                                Hari Ini
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("7d")}>
                                7 Hari
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("month")}>
                                Bulan Ini
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("last_month")}>
                                Bulan Lalu
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("quarter")}>
                                Triwulan Ini
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyDatePreset("year")}>
                                Tahun Ini
                            </Button>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="space-y-1.5">
                            <Label className="text-xs flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5" /> Tanggal Mulai
                            </Label>
                            <Input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5" /> Tanggal Akhir
                            </Label>
                            <Input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Kategori Tiket</Label>
                            <Select value={category} onValueChange={setCategory}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Semua Kategori" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Kategori</SelectItem>
                                    {(dynamicCategories || []).map((c) => (
                                        <SelectItem key={c.id} value={c.slug}>
                                            {c.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Status Tiket</Label>
                            <Select value={status} onValueChange={setStatus}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Semua Status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Status</SelectItem>
                                    <SelectItem value="open">Menunggu</SelectItem>
                                    <SelectItem value="in_progress">Diproses</SelectItem>
                                    <SelectItem value="resolved">Selesai</SelectItem>
                                    <SelectItem value="closed">Ditutup</SelectItem>
                                    <SelectItem value="draft">Draf</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                        <div className="space-y-1.5">
                            <Label className="text-xs">Prioritas SLA</Label>
                            <Select value={priority} onValueChange={setPriority}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Semua Prioritas" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Prioritas</SelectItem>
                                    <SelectItem value="urgent">Urgent (≤ 4 Jam)</SelectItem>
                                    <SelectItem value="high">Tinggi (≤ 8 Jam)</SelectItem>
                                    <SelectItem value="medium">Sedang (≤ 24 Jam)</SelectItem>
                                    <SelectItem value="low">Rendah (≤ 48 Jam)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Teknisi</Label>
                            <Select value={technicianId} onValueChange={setTechnicianId}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Semua Teknisi" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Teknisi</SelectItem>
                                    {filterOptions.technicians.map((tech) => (
                                        <SelectItem key={tech.id} value={tech.id}>
                                            {tech.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs">Lokasi / Unit</Label>
                            <Select value={locationId} onValueChange={setLocationId}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Semua Lokasi" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Lokasi</SelectItem>
                                    {filterOptions.locations.map((loc) => (
                                        <SelectItem key={loc.id} value={loc.id}>
                                            {loc.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <Button
                            onClick={() => loadReport()}
                            disabled={isPending}
                            className="w-full gap-2"
                        >
                            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                            Tampilkan Laporan
                        </Button>
                    </div>
                </CardContent>
            </Card>

            {isInitialLoad && isPending ? (
                <div className="flex items-center justify-center h-64">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
            ) : report ? (
                <>
                    {/* Executive KPI Cards */}
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground">
                                    Total Tiket Masuk
                                </CardTitle>
                                <TicketIcon className="h-4 w-4 text-primary" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold">{report.summary.total_tickets}</div>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {report.summary.open_count} menunggu • {report.summary.in_progress_count} diproses
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground">
                                    Tiket Selesai
                                </CardTitle>
                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-green-600">
                                    {report.summary.completed_count}
                                    <span className="text-sm font-normal text-muted-foreground ml-1.5">
                                        ({report.summary.completion_rate}%)
                                    </span>
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {report.summary.resolved_count} resolved • {report.summary.closed_count} closed
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground">
                                    Kepatuhan SLA
                                </CardTitle>
                                <ShieldCheck className="h-4 w-4 text-blue-600" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-blue-600">
                                    {report.summary.sla_compliance_rate !== null
                                        ? `${report.summary.sla_compliance_rate}%`
                                        : "-"}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {report.summary.sla_on_time} tepat waktu • {report.summary.sla_breached} lewat SLA
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground">
                                    Rata-rata Penanganan
                                </CardTitle>
                                <Clock className="h-4 w-4 text-orange-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold">
                                    {formatDuration(report.summary.avg_resolution_hours)}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">
                                    Dari dibuat hingga selesai
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground">
                                    Pemakaian Sparepart
                                </CardTitle>
                                <Package className="h-4 w-4 text-purple-600" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold">
                                    {formatCurrency(report.summary.total_parts_cost)}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {report.summary.total_parts_quantity} unit item terpakai
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Tabs */}
                    <Tabs defaultValue="overview" className="space-y-4">
                        <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4 print:hidden">
                            <TabsTrigger value="overview" className="gap-1.5">
                                <BarChart3 className="h-4 w-4" />
                                Grafik &amp; Kategori
                            </TabsTrigger>
                            <TabsTrigger value="performance" className="gap-1.5">
                                <Users className="h-4 w-4" />
                                Teknisi, Lokasi &amp; Aset
                            </TabsTrigger>
                            <TabsTrigger value="parts" className="gap-1.5">
                                <Wrench className="h-4 w-4" />
                                Sparepart ({report.parts_usage.length})
                            </TabsTrigger>
                            <TabsTrigger value="details" className="gap-1.5">
                                <TicketIcon className="h-4 w-4" />
                                Rincian Tiket ({report.tickets.length})
                            </TabsTrigger>
                        </TabsList>

                        {/* Tab 1: Overview & Category */}
                        <TabsContent value="overview" className="space-y-4">
                            <div className="grid gap-4 lg:grid-cols-2">
                                <Card>
                                    <CardHeader>
                                        <CardTitle className="text-base">Tren Harian Tiket Masuk vs Selesai</CardTitle>
                                        <CardDescription>
                                            Periode {report.filters.startDate} s/d {report.filters.endDate}
                                        </CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                        {report.daily_trend.length > 0 ? (
                                            <div className="h-72">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <AreaChart data={report.daily_trend}>
                                                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                                                        <XAxis dataKey="label" fontSize={11} />
                                                        <YAxis allowDecimals={false} fontSize={11} />
                                                        <Tooltip />
                                                        <Legend />
                                                        <Area
                                                            type="monotone"
                                                            dataKey="created"
                                                            name="Tiket Masuk"
                                                            stroke="#3b82f6"
                                                            fill="#3b82f6"
                                                            fillOpacity={0.2}
                                                        />
                                                        <Area
                                                            type="monotone"
                                                            dataKey="resolved"
                                                            name="Tiket Selesai"
                                                            stroke="#10b981"
                                                            fill="#10b981"
                                                            fillOpacity={0.2}
                                                        />
                                                    </AreaChart>
                                                </ResponsiveContainer>
                                            </div>
                                        ) : (
                                            <p className="text-sm text-muted-foreground text-center py-12">
                                                Rentang waktu terlalu panjang untuk grafik harian (maks. 180 hari). Gunakan tab Rincian atau Export Excel.
                                            </p>
                                        )}
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader>
                                        <CardTitle className="text-base">Distribusi Tiket per Kategori</CardTitle>
                                        <CardDescription>Perbandingan jumlah tiket masuk &amp; selesai tiap kategori</CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="h-72">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart
                                                    data={report.by_category.map((c) => ({
                                                        name: c.label,
                                                        Total: c.total,
                                                        Selesai: c.resolved + c.closed,
                                                        Aktif: c.open + c.in_progress,
                                                    }))}
                                                >
                                                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                                                    <XAxis dataKey="name" fontSize={11} />
                                                    <YAxis allowDecimals={false} fontSize={11} />
                                                    <Tooltip />
                                                    <Legend />
                                                    <Bar dataKey="Total" fill="#6366f1" radius={[4, 4, 0, 0]} />
                                                    <Bar dataKey="Selesai" fill="#10b981" radius={[4, 4, 0, 0]} />
                                                    <Bar dataKey="Aktif" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                                </BarChart>
                                            </ResponsiveContainer>
                                        </div>
                                    </CardContent>
                                </Card>
                            </div>

                            {/* Category Summary Table */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Rekapitulasi Lengkap per Kategori</CardTitle>
                                </CardHeader>
                                <CardContent className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="border-b text-muted-foreground text-xs">
                                                <th className="text-left py-2.5 px-2">Kategori</th>
                                                <th className="text-right py-2.5 px-2">Total</th>
                                                <th className="text-right py-2.5 px-2">Menunggu</th>
                                                <th className="text-right py-2.5 px-2">Diproses</th>
                                                <th className="text-right py-2.5 px-2">Selesai/Tutup</th>
                                                <th className="text-right py-2.5 px-2">% Selesai</th>
                                                <th className="text-right py-2.5 px-2">Rata-rata Waktu</th>
                                                <th className="text-right py-2.5 px-2">Kepatuhan SLA</th>
                                                <th className="text-right py-2.5 px-2">Biaya Sparepart</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {report.by_category.map((c) => (
                                                <tr key={c.category} className="border-b last:border-0">
                                                    <td className="py-2.5 px-2 font-medium">{c.label}</td>
                                                    <td className="py-2.5 px-2 text-right font-semibold">{c.total}</td>
                                                    <td className="py-2.5 px-2 text-right text-yellow-600">{c.open}</td>
                                                    <td className="py-2.5 px-2 text-right text-blue-600">{c.in_progress}</td>
                                                    <td className="py-2.5 px-2 text-right text-green-600">{c.resolved + c.closed}</td>
                                                    <td className="py-2.5 px-2 text-right">{c.completion_rate}%</td>
                                                    <td className="py-2.5 px-2 text-right">{formatDuration(c.avg_resolution_hours)}</td>
                                                    <td className="py-2.5 px-2 text-right">
                                                        {c.sla_compliance_rate !== null
                                                            ? `${c.sla_compliance_rate}% (${c.sla_compliant}/${c.sla_checked})`
                                                            : "-"}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-right">{formatCurrency(c.parts_cost)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </CardContent>
                            </Card>

                            {/* Priority Breakdown */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Distribusi Prioritas &amp; Kepatuhan Target SLA</CardTitle>
                                </CardHeader>
                                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    {report.by_priority.map((p) => (
                                        <div key={p.priority} className="rounded-lg border p-3.5 space-y-1.5">
                                            <div className="flex items-center justify-between">
                                                <Badge variant="outline" className={priorityColors[p.priority]}>
                                                    {p.label}
                                                </Badge>
                                                <span className="text-lg font-bold">{p.count}</span>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                Tepat SLA:{" "}
                                                {p.sla_checked > 0
                                                    ? `${Math.round((p.sla_on_time / p.sla_checked) * 100)}% (${p.sla_on_time}/${p.sla_checked})`
                                                    : "-"}
                                            </p>
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        </TabsContent>

                        {/* Tab 2: Technician, Location & Asset */}
                        <TabsContent value="performance" className="space-y-4">
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Performa Teknisi IT</CardTitle>
                                </CardHeader>
                                <CardContent className="overflow-x-auto">
                                    {report.by_technician.length > 0 ? (
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="border-b text-muted-foreground text-xs">
                                                    <th className="text-left py-2.5 px-2">Teknisi</th>
                                                    <th className="text-right py-2.5 px-2">Total Ditugaskan</th>
                                                    <th className="text-right py-2.5 px-2">Selesai</th>
                                                    <th className="text-right py-2.5 px-2">Aktif</th>
                                                    <th className="text-right py-2.5 px-2">Rata-rata Penanganan</th>
                                                    <th className="text-right py-2.5 px-2">Kepatuhan SLA</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {report.by_technician.map((t) => (
                                                    <tr key={t.id} className="border-b last:border-0">
                                                        <td className="py-2.5 px-2 font-medium">{t.name}</td>
                                                        <td className="py-2.5 px-2 text-right font-semibold">{t.total_assigned}</td>
                                                        <td className="py-2.5 px-2 text-right text-green-600">{t.completed}</td>
                                                        <td className="py-2.5 px-2 text-right text-yellow-600">{t.active}</td>
                                                        <td className="py-2.5 px-2 text-right">{formatDuration(t.avg_resolution_hours)}</td>
                                                        <td className="py-2.5 px-2 text-right">
                                                            {t.sla_compliance_rate !== null
                                                                ? `${t.sla_compliance_rate}% (${t.sla_compliant}/${t.sla_checked})`
                                                                : "-"}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : (
                                        <p className="text-sm text-muted-foreground py-6 text-center">Belum ada data teknisi.</p>
                                    )}
                                </CardContent>
                            </Card>

                            <div className="grid gap-4 lg:grid-cols-2">
                                <Card>
                                    <CardHeader>
                                        <CardTitle className="text-base">Rekap per Lokasi / Unit Pelapor</CardTitle>
                                    </CardHeader>
                                    <CardContent className="overflow-x-auto">
                                        {report.by_location.length > 0 ? (
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b text-muted-foreground text-xs">
                                                        <th className="text-left py-2 px-2">Lokasi / Unit</th>
                                                        <th className="text-right py-2 px-2">Total</th>
                                                        <th className="text-right py-2 px-2">Selesai</th>
                                                        <th className="text-right py-2 px-2">Aktif</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {report.by_location.map((l) => (
                                                        <tr key={l.location_id} className="border-b last:border-0">
                                                            <td className="py-2 px-2 font-medium">{l.location_name}</td>
                                                            <td className="py-2 px-2 text-right font-semibold">{l.total}</td>
                                                            <td className="py-2 px-2 text-right text-green-600">{l.completed}</td>
                                                            <td className="py-2 px-2 text-right text-yellow-600">{l.active}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        ) : (
                                            <p className="text-sm text-muted-foreground py-6 text-center">Tidak ada data lokasi.</p>
                                        )}
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader>
                                        <CardTitle className="text-base">Aset Terkait Tiket Terbanyak</CardTitle>
                                    </CardHeader>
                                    <CardContent className="overflow-x-auto">
                                        {report.by_asset.length > 0 ? (
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b text-muted-foreground text-xs">
                                                        <th className="text-left py-2 px-2">Aset</th>
                                                        <th className="text-right py-2 px-2">Tiket</th>
                                                        <th className="text-right py-2 px-2">Aktif</th>
                                                        <th className="text-right py-2 px-2">Biaya Parts</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {report.by_asset.map((a) => (
                                                        <tr key={a.asset_id} className="border-b last:border-0">
                                                            <td className="py-2 px-2">
                                                                <p className="font-medium">{a.asset_name}</p>
                                                                <p className="text-xs text-muted-foreground">
                                                                    {a.asset_code} • {a.location_name}
                                                                </p>
                                                            </td>
                                                            <td className="py-2 px-2 text-right font-semibold">{a.total_tickets}</td>
                                                            <td className="py-2 px-2 text-right text-yellow-600">{a.open_tickets}</td>
                                                            <td className="py-2 px-2 text-right">{formatCurrency(a.parts_cost)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        ) : (
                                            <p className="text-sm text-muted-foreground py-6 text-center">
                                                Tidak ada tiket yang terhubung ke aset spesifik pada periode ini.
                                            </p>
                                        )}
                                    </CardContent>
                                </Card>
                            </div>
                        </TabsContent>

                        {/* Tab 3: Parts Usage */}
                        <TabsContent value="parts">
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Rincian Pemakaian Sparepart / ATK pada Tiket</CardTitle>
                                    <CardDescription>
                                        Total {report.summary.total_parts_quantity} unit item terpakai dengan estimasi biaya {formatCurrency(report.summary.total_parts_cost)}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="overflow-x-auto">
                                    {report.parts_usage.length > 0 ? (
                                        <table className="w-full text-sm">
                                            <thead>
                                                <tr className="border-b text-muted-foreground text-xs">
                                                    <th className="text-left py-2.5 px-2">Nama Barang / Sparepart</th>
                                                    <th className="text-left py-2.5 px-2">Satuan</th>
                                                    <th className="text-right py-2.5 px-2">Jumlah Tiket</th>
                                                    <th className="text-right py-2.5 px-2">Total Qty</th>
                                                    <th className="text-right py-2.5 px-2">Harga Satuan</th>
                                                    <th className="text-right py-2.5 px-2">Total Biaya</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {report.parts_usage.map((p) => (
                                                    <tr key={p.item_id} className="border-b last:border-0">
                                                        <td className="py-2.5 px-2 font-medium">{p.name}</td>
                                                        <td className="py-2.5 px-2 text-muted-foreground">{p.unit}</td>
                                                        <td className="py-2.5 px-2 text-right">{p.ticket_count}</td>
                                                        <td className="py-2.5 px-2 text-right font-semibold">{p.total_quantity}</td>
                                                        <td className="py-2.5 px-2 text-right">{formatCurrency(p.unit_price)}</td>
                                                        <td className="py-2.5 px-2 text-right font-semibold">{formatCurrency(p.total_cost)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : (
                                        <p className="text-sm text-muted-foreground py-8 text-center">
                                            Belum ada pemakaian sparepart atau barang ATK pada tiket di periode ini.
                                        </p>
                                    )}
                                </CardContent>
                            </Card>
                        </TabsContent>

                        {/* Tab 4: Full Ticket Details */}
                        <TabsContent value="details">
                            <Card>
                                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div>
                                        <CardTitle className="text-base">Daftar Rincian Tiket ({filteredDetailTickets.length})</CardTitle>
                                        <CardDescription>Data detail seluruh tiket sesuai filter aktif</CardDescription>
                                    </div>
                                    <div className="relative w-full sm:w-72 print:hidden">
                                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            placeholder="Cari ID, judul, pelapor, lokasi, aset..."
                                            value={detailSearch}
                                            onChange={(e) => {
                                                setDetailSearch(e.target.value);
                                                setDetailPage(1);
                                            }}
                                            className="pl-8"
                                        />
                                    </div>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="overflow-x-auto">
                                        {pagedDetailTickets.length > 0 ? (
                                            <table className="w-full text-xs sm:text-sm">
                                                <thead>
                                                    <tr className="border-b text-muted-foreground text-xs">
                                                        <th className="text-left py-2.5 px-2">ID &amp; Tanggal</th>
                                                        <th className="text-left py-2.5 px-2">Tiket &amp; Catatan</th>
                                                        <th className="text-left py-2.5 px-2">Pelapor / Lokasi / Aset</th>
                                                        <th className="text-left py-2.5 px-2">Kategori &amp; Prioritas</th>
                                                        <th className="text-left py-2.5 px-2">Status &amp; SLA</th>
                                                        <th className="text-left py-2.5 px-2">Teknisi &amp; Durasi</th>
                                                        <th className="text-right py-2.5 px-2">Sparepart</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {pagedDetailTickets.map((t) => (
                                                        <tr key={t.id} className="border-b last:border-0 align-top">
                                                            <td className="py-2.5 px-2 whitespace-nowrap">
                                                                <p className="font-mono font-semibold text-xs">{t.short_code}</p>
                                                                <p className="text-[11px] text-muted-foreground">
                                                                    {formatDateTime(t.created_at)}
                                                                </p>
                                                            </td>
                                                            <td className="py-2.5 px-2 max-w-[260px]">
                                                                <p className="font-medium">{t.title}</p>
                                                                {t.resolution_notes && (
                                                                    <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                                                                        Solusi: {t.resolution_notes}
                                                                    </p>
                                                                )}
                                                            </td>
                                                            <td className="py-2.5 px-2">
                                                                <p className="font-medium text-xs">{t.requester_name}</p>
                                                                <p className="text-[11px] text-muted-foreground">{t.location_name}</p>
                                                                {t.asset_name && (
                                                                    <p className="text-[11px] text-blue-600 dark:text-blue-400">
                                                                        {t.asset_name} ({t.asset_code})
                                                                    </p>
                                                                )}
                                                            </td>
                                                            <td className="py-2.5 px-2 space-y-1">
                                                                <Badge variant="outline" className="text-[11px] block w-fit">
                                                                    {dynamicCategoryLabels[t.category] || t.category}
                                                                </Badge>
                                                                <Badge variant="outline" className={`text-[11px] block w-fit ${priorityColors[t.priority]}`}>
                                                                    {priorityLabels[t.priority] || t.priority}
                                                                </Badge>
                                                            </td>
                                                            <td className="py-2.5 px-2 space-y-1">
                                                                <Badge className={`text-[11px] block w-fit ${statusColors[t.status]}`}>
                                                                    {statusLabels[t.status] || t.status}
                                                                </Badge>
                                                                <Badge variant="outline" className={`text-[11px] block w-fit ${slaBadgeColors[t.sla_status]}`}>
                                                                    {slaLabels[t.sla_status]}
                                                                </Badge>
                                                            </td>
                                                            <td className="py-2.5 px-2">
                                                                <p className="text-xs font-medium">{t.assignee_name}</p>
                                                                <p className="text-[11px] text-muted-foreground">
                                                                    {t.resolution_hours !== null
                                                                        ? `Selesai: ${formatDuration(t.resolution_hours)}`
                                                                        : `Target ≤ ${t.sla_target_hours} jam`}
                                                                </p>
                                                            </td>
                                                            <td className="py-2.5 px-2 text-right">
                                                                {t.parts_count > 0 ? (
                                                                    <div>
                                                                        <p className="text-xs font-medium">{formatCurrency(t.parts_cost)}</p>
                                                                        <p className="text-[11px] text-muted-foreground max-w-[160px] truncate ml-auto" title={t.parts_summary}>
                                                                            {t.parts_summary}
                                                                        </p>
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-muted-foreground">-</span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        ) : (
                                            <p className="text-sm text-muted-foreground py-8 text-center">
                                                Tidak ada tiket yang sesuai dengan filter.
                                            </p>
                                        )}
                                    </div>

                                    {totalDetailPages > 1 && (
                                        <div className="flex items-center justify-between pt-2 print:hidden">
                                            <p className="text-xs text-muted-foreground">
                                                Halaman {detailPage} dari {totalDetailPages} ({filteredDetailTickets.length} tiket)
                                            </p>
                                            <div className="flex gap-2">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={detailPage <= 1}
                                                    onClick={() => setDetailPage((p) => p - 1)}
                                                >
                                                    Sebelumnya
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={detailPage >= totalDetailPages}
                                                    onClick={() => setDetailPage((p) => p + 1)}
                                                >
                                                    Berikutnya
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        </TabsContent>
                    </Tabs>
                </>
            ) : null}
        </div>
    );
}
