"use client";

import { useMemo, useState, useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
    Shield,
    Plus,
    Save,
    Trash2,
    CheckSquare,
    Square,
    Lock,
    Loader2,
    Pencil,
    Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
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
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PermissionDefinition, RoleDefinition } from "@/lib/rbac";
import {
    createCustomRole,
    deleteCustomRole,
    saveRolePermissions,
    updateRoleDetails,
    type RolesMatrixData,
} from "../actions";

export function RolesClient({ initialData }: { initialData: RolesMatrixData }) {
    const queryClient = useQueryClient();
    const [isPending, startTransition] = useTransition();

    const [roles, setRoles] = useState<RoleDefinition[]>(initialData.roles);
    const [permissions] = useState<PermissionDefinition[]>(initialData.permissions);
    const [rolePermsMap, setRolePermsMap] = useState<Record<string, string[]>>(
        initialData.rolePermissions
    );

    const [selectedSlug, setSelectedSlug] = useState<string>(
        initialData.roles.find((r) => r.slug !== "admin")?.slug || initialData.roles[0]?.slug || "user"
    );
    const [searchQuery, setSearchQuery] = useState("");
    const [dirtySlugs, setDirtySlugs] = useState<Set<string>>(new Set());

    // Create / Edit Role Dialog
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [editingRole, setEditingRole] = useState<RoleDefinition | null>(null);
    const [roleName, setRoleName] = useState("");
    const [roleSlug, setRoleSlug] = useState("");
    const [roleDesc, setRoleDesc] = useState("");
    const [roleUnitScope, setRoleUnitScope] = useState<"none" | "simrs" | "ipsrs">("none");
    const [templateSlug, setTemplateSlug] = useState<string>("user");

    // Delete Role Dialog
    const [roleToDelete, setRoleToDelete] = useState<RoleDefinition | null>(null);

    const selectedRole = roles.find((r) => r.slug === selectedSlug) || roles[0];
    const isAdminRole = selectedRole?.slug === "admin";
    const activeCodes = new Set(rolePermsMap[selectedSlug] || []);
    const isDirty = dirtySlugs.has(selectedSlug);

    const groupedPermissions = useMemo(() => {
        const q = searchQuery.toLowerCase().trim();
        const groups = new Map<string, PermissionDefinition[]>();
        for (const p of permissions) {
            if (
                q &&
                !p.name.toLowerCase().includes(q) &&
                !p.code.toLowerCase().includes(q) &&
                !p.module.toLowerCase().includes(q)
            ) {
                continue;
            }
            const list = groups.get(p.module) || [];
            list.push(p);
            groups.set(p.module, list);
        }
        return Array.from(groups.entries());
    }, [permissions, searchQuery]);

    const togglePermission = (code: string) => {
        if (isAdminRole) return;
        const next = new Set(activeCodes);
        if (next.has(code)) {
            next.delete(code);
        } else {
            next.add(code);
        }
        setRolePermsMap((prev) => ({ ...prev, [selectedSlug]: Array.from(next) }));
        setDirtySlugs((prev) => new Set(prev).add(selectedSlug));
    };

    const toggleModuleAll = (modulePerms: PermissionDefinition[], enable: boolean) => {
        if (isAdminRole) return;
        const next = new Set(activeCodes);
        for (const p of modulePerms) {
            if (enable) next.add(p.code);
            else next.delete(p.code);
        }
        setRolePermsMap((prev) => ({ ...prev, [selectedSlug]: Array.from(next) }));
        setDirtySlugs((prev) => new Set(prev).add(selectedSlug));
    };

    const handleSavePermissions = () => {
        if (!selectedRole || isAdminRole) return;
        startTransition(async () => {
            const res = await saveRolePermissions({
                roleSlug: selectedRole.slug,
                allowedPermissionCodes: rolePermsMap[selectedRole.slug] || [],
            });
            if (res.success) {
                toast.success(`Hak akses untuk role "${selectedRole.name}" berhasil disimpan!`);
                setDirtySlugs((prev) => {
                    const next = new Set(prev);
                    next.delete(selectedRole.slug);
                    return next;
                });
                queryClient.invalidateQueries({ queryKey: ["rbac-permissions"] });
            } else {
                toast.error(res.error || "Gagal menyimpan hak akses");
            }
        });
    };

    const openCreateModal = () => {
        setEditingRole(null);
        setRoleName("");
        setRoleSlug("");
        setRoleDesc("");
        setRoleUnitScope("none");
        setTemplateSlug("user");
        setIsCreateOpen(true);
    };

    const openEditModal = (role: RoleDefinition) => {
        setEditingRole(role);
        setRoleName(role.name);
        setRoleSlug(role.slug);
        setRoleDesc(role.description || "");
        setRoleUnitScope(role.default_unit_scope || "none");
        setIsCreateOpen(true);
    };

    const handleSubmitRole = () => {
        if (!roleName.trim()) {
            toast.error("Nama role wajib diisi");
            return;
        }
        startTransition(async () => {
            if (editingRole) {
                const res = await updateRoleDetails({
                    id: editingRole.id,
                    name: roleName,
                    description: roleDesc,
                    default_unit_scope: roleUnitScope === "none" ? null : roleUnitScope,
                });
                if (res.success) {
                    toast.success("Role berhasil diperbarui");
                    setRoles((prev) =>
                        prev.map((r) =>
                            r.id === editingRole.id
                                ? {
                                      ...r,
                                      name: roleName.trim(),
                                      description: roleDesc.trim() || null,
                                      default_unit_scope: roleUnitScope === "none" ? null : roleUnitScope,
                                  }
                                : r
                        )
                    );
                    setIsCreateOpen(false);
                    queryClient.invalidateQueries({ queryKey: ["rbac-roles"] });
                } else {
                    toast.error(res.error || "Gagal memperbarui role");
                }
            } else {
                const res = await createCustomRole({
                    name: roleName,
                    slug: roleSlug || undefined,
                    description: roleDesc,
                    default_unit_scope: roleUnitScope === "none" ? null : roleUnitScope,
                    template_role_slug: templateSlug,
                });
                if (res.success && res.data) {
                    const created = res.data;
                    toast.success(`Role baru "${created.name}" berhasil dibuat!`);
                    setRoles((prev) => [...prev, created]);
                    setRolePermsMap((prev) => ({
                        ...prev,
                        [created.slug]: [...(prev[templateSlug] || ["menu.dashboard"])],
                    }));
                    setSelectedSlug(created.slug);
                    setIsCreateOpen(false);
                    queryClient.invalidateQueries({ queryKey: ["rbac-roles"] });
                } else {
                    toast.error(res.error || "Gagal membuat role baru");
                }
            }
        });
    };

    const handleDeleteRole = () => {
        if (!roleToDelete) return;
        startTransition(async () => {
            const res = await deleteCustomRole(roleToDelete.id);
            if (res.success) {
                toast.success(`Role "${roleToDelete.name}" berhasil dihapus`);
                setRoles((prev) => prev.filter((r) => r.id !== roleToDelete.id));
                if (selectedSlug === roleToDelete.slug) {
                    setSelectedSlug("user");
                }
                setRoleToDelete(null);
                queryClient.invalidateQueries({ queryKey: ["rbac-roles"] });
            } else {
                toast.error(res.error || "Gagal menghapus role");
            }
        });
    };

    return (
        <div className="space-y-6 pb-10">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
                        <Shield className="h-6 w-6 text-primary" />
                        Role & Hak Akses Dinamis
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        Buat role baru dan atur izin akses menu maupun fitur untuk masing-masing role.
                    </p>
                </div>
                <Button onClick={openCreateModal}>
                    <Plus className="h-4 w-4 mr-2" />
                    Tambah Role Baru
                </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Roles List */}
                <div className="lg:col-span-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 mb-2">
                        Daftar Role ({roles.length})
                    </div>
                    {roles.map((r) => {
                        const isSelected = r.slug === selectedSlug;
                        const permCount =
                            r.slug === "admin"
                                ? permissions.length
                                : (rolePermsMap[r.slug] || []).length;
                        return (
                            <div
                                key={r.id}
                                onClick={() => setSelectedSlug(r.slug)}
                                className={`rounded-xl border p-3.5 cursor-pointer transition-all ${
                                    isSelected
                                        ? "border-primary bg-primary/5 shadow-xs"
                                        : "bg-card hover:bg-muted/40"
                                }`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-semibold text-sm truncate">
                                                {r.name}
                                            </span>
                                            {r.is_system ? (
                                                <Badge variant="secondary" className="text-[10px]">
                                                    Bawaan
                                                </Badge>
                                            ) : (
                                                <Badge variant="outline" className="text-[10px] border-blue-500/40 text-blue-600">
                                                    Kustom
                                                </Badge>
                                            )}
                                            {dirtySlugs.has(r.slug) && (
                                                <Badge className="text-[10px] bg-amber-500 text-white">
                                                    Belum disimpan
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="text-xs text-muted-foreground font-mono mt-0.5">
                                            {r.slug}
                                            {r.default_unit_scope ? ` • Unit: ${r.default_unit_scope.toUpperCase()}` : ""}
                                        </div>
                                        {r.description && (
                                            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                                                {r.description}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                openEditModal(r);
                                            }}
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                        </Button>
                                        {!r.is_system && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="h-7 w-7 text-destructive hover:text-destructive"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setRoleToDelete(r);
                                                }}
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                        )}
                                    </div>
                                </div>
                                <div className="mt-2 text-[11px] text-muted-foreground">
                                    {permCount} dari {permissions.length} izin aktif
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Right Column: Permission Matrix for Selected Role */}
                <div className="lg:col-span-8 space-y-4">
                    {selectedRole && (
                        <div className="rounded-xl border bg-card p-4 sm:p-5 space-y-5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-lg font-bold">{selectedRole.name}</h2>
                                        {isAdminRole && (
                                            <Badge variant="secondary" className="gap-1">
                                                <Lock className="h-3 w-3" /> Akses Penuh Terkunci
                                            </Badge>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        Aktifkan atau matikan izin akses menu dan fitur untuk role{" "}
                                        <span className="font-mono font-semibold">{selectedRole.slug}</span>.
                                    </p>
                                </div>

                                {!isAdminRole && (
                                    <Button
                                        onClick={handleSavePermissions}
                                        disabled={isPending || !isDirty}
                                    >
                                        {isPending ? (
                                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                        ) : (
                                            <Save className="h-4 w-4 mr-2" />
                                        )}
                                        Simpan Perubahan
                                    </Button>
                                )}
                            </div>

                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    placeholder="Cari nama izin atau modul..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="pl-9"
                                />
                            </div>

                            <div className="space-y-4">
                                {groupedPermissions.map(([moduleName, modulePerms]) => {
                                    const allEnabled = modulePerms.every((p) => activeCodes.has(p.code));
                                    return (
                                        <div key={moduleName} className="rounded-xl border overflow-hidden">
                                            <div className="bg-muted/40 px-4 py-2.5 border-b flex items-center justify-between gap-2">
                                                <span className="font-semibold text-sm">{moduleName}</span>
                                                {!isAdminRole && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 text-xs"
                                                        onClick={() => toggleModuleAll(modulePerms, !allEnabled)}
                                                    >
                                                        {allEnabled ? (
                                                            <>
                                                                <Square className="h-3.5 w-3.5 mr-1.5" /> Matikan Semua
                                                            </>
                                                        ) : (
                                                            <>
                                                                <CheckSquare className="h-3.5 w-3.5 mr-1.5" /> Aktifkan Semua
                                                            </>
                                                        )}
                                                    </Button>
                                                )}
                                            </div>
                                            <div className="divide-y">
                                                {modulePerms.map((perm) => {
                                                    const checked = isAdminRole || activeCodes.has(perm.code);
                                                    return (
                                                        <label
                                                            key={perm.code}
                                                            className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-muted/20 cursor-pointer"
                                                        >
                                                            <div className="min-w-0">
                                                                <div className="text-sm font-medium">
                                                                    {perm.name}
                                                                </div>
                                                                <div className="text-xs text-muted-foreground font-mono">
                                                                    {perm.code}
                                                                    {perm.route_pattern ? ` (${perm.route_pattern})` : ""}
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                role="switch"
                                                                aria-checked={checked}
                                                                disabled={isAdminRole}
                                                                onClick={() => togglePermission(perm.code)}
                                                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                                                                    checked ? "bg-primary" : "bg-input"
                                                                }`}
                                                            >
                                                                <span
                                                                    className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                                                                        checked ? "translate-x-5" : "translate-x-0"
                                                                    }`}
                                                                />
                                                            </button>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Create / Edit Role Modal */}
            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                <DialogContent className="sm:max-w-[460px]">
                    <DialogHeader>
                        <DialogTitle>{editingRole ? "Edit Role" : "Tambah Role Baru"}</DialogTitle>
                        <DialogDescription>
                            {editingRole
                                ? "Ubah nama tampilan, deskripsi, atau unit default role."
                                : "Buat role baru dan salin template hak akses dari role yang sudah ada."}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 pt-2">
                        <div className="space-y-2">
                            <Label>Nama Role *</Label>
                            <Input
                                placeholder="Contoh: Admin Gudang ATK"
                                value={roleName}
                                onChange={(e) => {
                                    setRoleName(e.target.value);
                                    if (!editingRole) {
                                        setRoleSlug(
                                            e.target.value
                                                .toLowerCase()
                                                .replace(/[^a-z0-9]+/g, "_")
                                                .replace(/^_+|_+$/g, "")
                                        );
                                    }
                                }}
                            />
                        </div>
                        {!editingRole && (
                            <div className="space-y-2">
                                <Label>Kode Slug Role *</Label>
                                <Input
                                    placeholder="admin_gudang_atk"
                                    value={roleSlug}
                                    onChange={(e) => setRoleSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
                                    className="font-mono"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Hanya huruf kecil, angka, dan underscore (_).
                                </p>
                            </div>
                        )}
                        <div className="space-y-2">
                            <Label>Deskripsi</Label>
                            <Input
                                placeholder="Keterangan singkat tanggung jawab role..."
                                value={roleDesc}
                                onChange={(e) => setRoleDesc(e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Kunci Unit Operasional (Opsional)</Label>
                            <Select
                                value={roleUnitScope}
                                onValueChange={(v) => setRoleUnitScope(v as "none" | "simrs" | "ipsrs")}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">Fleksibel (Bisa pilih SIMRS / IPSRS)</SelectItem>
                                    <SelectItem value="simrs">Khusus SIMRS / IT</SelectItem>
                                    <SelectItem value="ipsrs">Khusus IPSRS</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        {!editingRole && (
                            <div className="space-y-2">
                                <Label>Salin Hak Akses Awal Dari</Label>
                                <Select value={templateSlug} onValueChange={setTemplateSlug}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {roles
                                            .filter((r) => r.slug !== "admin")
                                            .map((r) => (
                                                <SelectItem key={r.slug} value={r.slug}>
                                                    {r.name} ({r.slug})
                                                </SelectItem>
                                            ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <div className="flex justify-end gap-2 pt-2">
                            <Button variant="outline" onClick={() => setIsCreateOpen(false)}>
                                Batal
                            </Button>
                            <Button onClick={handleSubmitRole} disabled={isPending}>
                                {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                {editingRole ? "Simpan" : "Buat Role"}
                            </Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation */}
            <AlertDialog open={!!roleToDelete} onOpenChange={(o) => !o && setRoleToDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Hapus Role &ldquo;{roleToDelete?.name}&rdquo;?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Role hanya dapat dihapus jika tidak ada pengguna yang sedang menggunakannya.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Batal</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDeleteRole} className="bg-destructive text-destructive-foreground">
                            Hapus Role
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
