"use client";

import { useState, useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTicketCategories, TicketCategory } from "@/hooks/api/use-ticket-categories";
import { useUnitScope } from "@/hooks/use-unit-scope";
import { UNIT_META } from "@/lib/unit-scope";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Loader2, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import {
    createTicketCategory,
    deleteTicketCategory,
    updateTicketCategory,
} from "../actions";

const COLOR_OPTIONS = [
    { value: "blue", label: "Biru", badge: "bg-blue-500/10 text-blue-600 border-blue-500/20" },
    { value: "purple", label: "Ungu", badge: "bg-purple-500/10 text-purple-600 border-purple-500/20" },
    { value: "green", label: "Hijau", badge: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" },
    { value: "amber", label: "Kuning / Oranye", badge: "bg-amber-500/10 text-amber-600 border-amber-500/20" },
    { value: "red", label: "Merah", badge: "bg-red-500/10 text-red-600 border-red-500/20" },
    { value: "cyan", label: "Cyan", badge: "bg-cyan-500/10 text-cyan-600 border-cyan-500/20" },
    { value: "slate", label: "Abu-abu", badge: "bg-slate-500/10 text-slate-600 border-slate-500/20" },
];

export default function TicketCategoriesClient() {
    const { unitScope } = useUnitScope();
    const { data: categories, isLoading } = useTicketCategories({ includeInactive: true });
    const queryClient = useQueryClient();
    const [isPending, startTransition] = useTransition();

    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editing, setEditing] = useState<TicketCategory | null>(null);
    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [color, setColor] = useState("blue");
    const [sortOrder, setSortOrder] = useState("0");
    const [isActive, setIsActive] = useState(true);

    const openAdd = () => {
        setEditing(null);
        setName("");
        setSlug("");
        setColor("blue");
        setSortOrder(String((categories?.length || 0) + 1));
        setIsActive(true);
        setIsDialogOpen(true);
    };

    const openEdit = (cat: TicketCategory) => {
        setEditing(cat);
        setName(cat.name);
        setSlug(cat.slug);
        setColor(cat.color || "blue");
        setSortOrder(String(cat.sort_order ?? 0));
        setIsActive(cat.is_active);
        setIsDialogOpen(true);
    };

    const handleSave = () => {
        if (!name.trim()) {
            toast.error("Nama kategori wajib diisi.");
            return;
        }

        startTransition(async () => {
            const payload = {
                name: name.trim(),
                slug: slug.trim() || undefined,
                color,
                sort_order: parseInt(sortOrder, 10) || 0,
                is_active: isActive,
            };

            const res = editing
                ? await updateTicketCategory(editing.id, payload)
                : await createTicketCategory(payload);

            if (res.success) {
                toast.success(editing ? "Kategori diperbarui" : "Kategori ditambahkan");
                queryClient.invalidateQueries({ queryKey: ["ticket-categories"] });
                setIsDialogOpen(false);
            } else {
                toast.error(res.error || "Gagal menyimpan kategori");
            }
        });
    };

    const handleDelete = (cat: TicketCategory) => {
        startTransition(async () => {
            const res = await deleteTicketCategory(cat.id);
            if (res.success) {
                toast.success(`Kategori "${cat.name}" dihapus`);
                queryClient.invalidateQueries({ queryKey: ["ticket-categories"] });
            } else {
                toast.error(res.error || "Gagal menghapus kategori");
            }
        });
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                        <Tag className="h-6 w-6 text-primary" />
                        Kategori Tiket Dinamis ({UNIT_META[unitScope].shortLabel})
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Kelola daftar kategori tiket khusus unit {UNIT_META[unitScope].label}. Perubahan otomatis berlaku pada Form Tiket, AI Voice Ticket, dan Laporan.
                    </p>
                </div>
                <Button onClick={openAdd} className="gap-2">
                    <Plus className="h-4 w-4" />
                    Tambah Kategori
                </Button>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Daftar Kategori ({categories?.length || 0})</CardTitle>
                    <CardDescription>
                        Setiap unit (SIMRS dan IPSRS) memiliki daftar kategori tiket masing-masing yang terpisah.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="h-6 w-6 animate-spin" />
                        </div>
                    ) : categories && categories.length > 0 ? (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b text-muted-foreground text-xs">
                                        <th className="text-left py-2.5 px-2">Urutan</th>
                                        <th className="text-left py-2.5 px-2">Nama Kategori</th>
                                        <th className="text-left py-2.5 px-2">Kode / Slug</th>
                                        <th className="text-left py-2.5 px-2">Status</th>
                                        <th className="text-right py-2.5 px-2">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {categories.map((cat) => {
                                        const colorCfg =
                                            COLOR_OPTIONS.find((c) => c.value === cat.color) || COLOR_OPTIONS[0];
                                        return (
                                            <tr key={cat.id} className="border-b last:border-0">
                                                <td className="py-2.5 px-2 font-mono text-xs">{cat.sort_order}</td>
                                                <td className="py-2.5 px-2">
                                                    <Badge variant="outline" className={colorCfg.badge}>
                                                        {cat.name}
                                                    </Badge>
                                                </td>
                                                <td className="py-2.5 px-2 font-mono text-xs text-muted-foreground">
                                                    {cat.slug}
                                                </td>
                                                <td className="py-2.5 px-2">
                                                    <Badge variant={cat.is_active ? "default" : "secondary"}>
                                                        {cat.is_active ? "Aktif" : "Nonaktif"}
                                                    </Badge>
                                                </td>
                                                <td className="py-2.5 px-2 text-right space-x-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => openEdit(cat)}
                                                        disabled={isPending}
                                                    >
                                                        <Pencil className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => handleDelete(cat)}
                                                        disabled={isPending}
                                                    >
                                                        <Trash2 className="h-4 w-4 text-destructive" />
                                                    </Button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground text-center py-8">
                            Belum ada kategori tiket untuk unit {UNIT_META[unitScope].shortLabel}.
                        </p>
                    )}
                </CardContent>
            </Card>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>
                            {editing ? "Edit Kategori Tiket" : "Tambah Kategori Tiket"}
                        </DialogTitle>
                        <DialogDescription>
                            Unit target: {UNIT_META[unitScope].label}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                            <Label>Nama Kategori *</Label>
                            <Input
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Mis. Kelistrikan & Panel"
                            />
                        </div>
                        {!editing && (
                            <div className="space-y-1.5">
                                <Label>Kode / Slug (Opsional)</Label>
                                <Input
                                    value={slug}
                                    onChange={(e) => setSlug(e.target.value)}
                                    placeholder="Otomatis dari nama jika dikosongkan"
                                />
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label>Warna Badge</Label>
                                <Select value={color} onValueChange={setColor}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {COLOR_OPTIONS.map((c) => (
                                            <SelectItem key={c.value} value={c.value}>
                                                {c.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label>Urutan Tampil</Label>
                                <Input
                                    type="number"
                                    value={sortOrder}
                                    onChange={(e) => setSortOrder(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="flex items-center space-x-2">
                            <input
                                id="cat-active"
                                type="checkbox"
                                checked={isActive}
                                onChange={(e) => setIsActive(e.target.checked)}
                                className="h-4 w-4 rounded border-gray-300"
                            />
                            <Label htmlFor="cat-active" className="cursor-pointer font-normal">
                                Kategori aktif (tampil di pilihan buat tiket)
                            </Label>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button onClick={handleSave} disabled={isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Simpan
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
