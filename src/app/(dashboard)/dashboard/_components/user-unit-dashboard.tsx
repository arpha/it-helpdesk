"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useUnitScope } from "@/hooks/use-unit-scope";
import { useTicketCategories } from "@/hooks/api/use-ticket-categories";
import { useLocations } from "@/hooks/api/use-locations";
import { UNIT_META, UnitScope } from "@/lib/unit-scope";
import { createTicket } from "@/app/(dashboard)/tickets/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { CheckCircle2, Clock, Loader2, MonitorCog, Plus, Ticket as TicketIcon, Wrench } from "lucide-react";

type UserTicketRow = {
    id: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    created_at: string;
    location?: { name: string } | null;
    assignee?: { full_name: string | null } | null;
};

type Props = {
    initialUnitScope: UnitScope;
    userName: string;
    tickets: UserTicketRow[];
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

export default function UserUnitDashboard({ initialUnitScope, userName, tickets }: Props) {
    const router = useRouter();
    const { setUnitScope } = useUnitScope();
    const activeUnit = initialUnitScope;
    const { data: categories } = useTicketCategories({ unitScope: activeUnit });
    const { data: locations } = useLocations();

    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [category, setCategory] = useState("");
    const [priority, setPriority] = useState("medium");
    const [locationId, setLocationId] = useState("");
    const [isPending, startTransition] = useTransition();

    const meta = UNIT_META[activeUnit];
    const openCount = tickets.filter((t) => t.status === "open" || t.status === "in_progress").length;
    const doneCount = tickets.filter((t) => t.status === "resolved" || t.status === "closed").length;

    const handleOpenCreate = () => {
        setTitle("");
        setDescription("");
        setCategory(categories?.[0]?.slug || (activeUnit === "ipsrs" ? "listrik" : "hardware"));
        setPriority("medium");
        setLocationId("");
        setIsCreateOpen(true);
    };

    const handleSubmit = () => {
        if (!title.trim()) {
            toast.error("Judul laporan wajib diisi.");
            return;
        }
        startTransition(async () => {
            const res = await createTicket({
                title: title.trim(),
                description: description.trim() || undefined,
                category: category || categories?.[0]?.slug || "hardware",
                priority,
                location_id: locationId || undefined,
                unit_scope: activeUnit,
            });
            if (res.success) {
                toast.success(`Laporan berhasil dikirim ke ${meta.shortLabel}`);
                setIsCreateOpen(false);
                router.refresh();
            } else {
                toast.error(res.error || "Gagal mengirim laporan");
            }
        });
    };

    return (
        <div className="space-y-6 pb-10">
            {/* Unit Switcher Portal Banner */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-5">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <Badge
                            className={
                                activeUnit === "ipsrs"
                                    ? "bg-amber-500/15 text-amber-600 border-amber-500/30"
                                    : "bg-primary/15 text-primary border-primary/30"
                            }
                            variant="outline"
                        >
                            Portal Pelapor: {meta.shortLabel}
                        </Badge>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        Dashboard {meta.label}
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        Halo {userName} — {meta.description}
                    </p>
                </div>

                {/* Switch between SIMRS Dashboard & IPSRS Dashboard */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border bg-muted/60 p-1">
                        {(["simrs", "ipsrs"] as UnitScope[]).map((u) => {
                            const selected = activeUnit === u;
                            return (
                                <button
                                    key={u}
                                    type="button"
                                    onClick={() => setUnitScope(u)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                        selected
                                            ? u === "ipsrs"
                                                ? "bg-amber-500 text-white shadow-xs"
                                                : "bg-primary text-primary-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {u === "ipsrs" ? <Wrench className="h-3.5 w-3.5" /> : <MonitorCog className="h-3.5 w-3.5" />}
                                    Dashboard {u === "ipsrs" ? "IPSRS" : "SIMRS"}
                                </button>
                            );
                        })}
                    </div>
                    <Button onClick={handleOpenCreate} className="gap-2">
                        <Plus className="h-4 w-4" />
                        Lapor Kendala {meta.shortLabel}
                    </Button>
                </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid gap-4 sm:grid-cols-3">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Total Laporan Anda ({meta.shortLabel})
                        </CardTitle>
                        <TicketIcon className="h-4 w-4 text-primary" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{tickets.length}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Sedang Diproses / Menunggu
                        </CardTitle>
                        <Clock className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-amber-600">{openCount}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardTitle className="text-xs font-medium text-muted-foreground">
                            Selesai Ditangani
                        </CardTitle>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-emerald-600">{doneCount}</div>
                    </CardContent>
                </Card>
            </div>

            {/* Ticket List for This Unit Only */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">
                        Riwayat Laporan Anda di {meta.shortLabel}
                    </CardTitle>
                    <CardDescription>
                        Menampilkan laporan khusus unit {meta.label}. Untuk melapor ke unit lain, gunakan tombol switcher Dashboard di atas.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {tickets.length > 0 ? (
                        <div className="divide-y">
                            {tickets.map((t) => {
                                const catLabel =
                                    categories?.find((c) => c.slug === t.category)?.name || t.category;
                                return (
                                    <div key={t.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div>
                                            <p className="font-medium text-sm">{t.title}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {t.id.slice(0, 8).toUpperCase()} • {catLabel}
                                                {t.location?.name ? ` • ${t.location.name}` : ""}
                                                {t.assignee?.full_name ? ` • Teknisi: ${t.assignee.full_name}` : ""}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <Badge className={statusColors[t.status] || ""}>
                                                {statusLabels[t.status] || t.status}
                                            </Badge>
                                            <span className="text-xs text-muted-foreground">
                                                {new Date(t.created_at).toLocaleDateString("id-ID", {
                                                    day: "2-digit",
                                                    month: "short",
                                                })}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground py-8 text-center">
                            Belum ada laporan Anda pada unit {meta.shortLabel}.
                        </p>
                    )}
                </CardContent>
            </Card>

            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Buat Laporan Kendala — {meta.shortLabel}</DialogTitle>
                        <DialogDescription>{meta.description}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                            <Label>Judul Kendala *</Label>
                            <Input
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder={
                                    activeUnit === "ipsrs"
                                        ? "Contoh: AC Ruang IGD Tidak Dingin / Bocor"
                                        : "Contoh: Printer Kasir Tidak Bisa Cetak"
                                }
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label>Kategori</Label>
                                <Select value={category} onValueChange={setCategory}>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Pilih kategori" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(categories || []).map((c) => (
                                            <SelectItem key={c.id} value={c.slug}>
                                                {c.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label>Prioritas</Label>
                                <Select value={priority} onValueChange={setPriority}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="low">Rendah</SelectItem>
                                        <SelectItem value="medium">Sedang</SelectItem>
                                        <SelectItem value="high">Tinggi</SelectItem>
                                        <SelectItem value="urgent">Urgent</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Lokasi / Ruangan</Label>
                            <Select value={locationId} onValueChange={setLocationId}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Pilih lokasi (opsional)" />
                                </SelectTrigger>
                                <SelectContent>
                                    {(locations || []).map((l) => (
                                        <SelectItem key={l.id} value={l.id}>
                                            {l.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Deskripsi Detail</Label>
                            <Textarea
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                rows={3}
                                placeholder="Jelaskan kendala atau kerusakan secara singkat..."
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsCreateOpen(false)}>
                            Batal
                        </Button>
                        <Button onClick={handleSubmit} disabled={isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Kirim Laporan
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
