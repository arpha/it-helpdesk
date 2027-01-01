"use client";

import { useState, useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useDataTable } from "@/hooks/use-data-table";
import { useAssets, useAllAssetsSummary, Asset } from "@/hooks/api/use-assets";
import { useVendors } from "@/hooks/api/use-asset-maintenance";
import { useAllAssetCategories } from "@/hooks/api/use-asset-categories";
import { useLocations } from "@/hooks/api/use-locations";
import { useAllUsers } from "@/hooks/api/use-all-users";
import { getSpecTemplate, SpecField } from "@/lib/asset-spec-templates";
import { DataTable, Column } from "@/components/ui/data-table";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
    MoreHorizontal,
    Eye,
    Pencil,
    Trash2,
    Plus,
    Loader2,
    FileSpreadsheet,
    Monitor,
    Upload,
    X,
    Check,
    ChevronsUpDown,
    QrCode,
    Printer,
    Link2,
    Unlink,
    CornerDownRight,
} from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { createAsset, updateAsset, deleteAsset, uploadAssetImage, generateAssetCode, updateBarcodeStatus, setAssetParent, getAssetsByIds, getAllAssetIds, getAllAssetsForExport } from "../actions";

const statusLabels: Record<string, string> = {
    active: "Active",
    maintenance: "Maintenance",
    damage: "Damage",
    disposed: "Disposed",
};

const statusColors: Record<string, string> = {
    active: "bg-green-500/10 text-green-500",
    maintenance: "bg-yellow-500/10 text-yellow-500",
    damage: "bg-red-500/10 text-red-500",
    disposed: "bg-gray-500/10 text-gray-500",
};

const barcodeStatusLabels: Record<string, string> = {
    not_printed: "Belum Dicetak",
    printed: "Sudah Dicetak",
    installed: "Terpasang",
};

const barcodeStatusColors: Record<string, string> = {
    not_printed: "bg-gray-500/10 text-gray-500",
    printed: "bg-blue-500/10 text-blue-500",
    installed: "bg-green-500/10 text-green-500",
};

const conditionLabels: Record<string, string> = {
    good: "Good",
    fair: "Fair",
    poor: "Poor",
};

function formatCurrency(amount: number): string {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        minimumFractionDigits: 0,
    }).format(amount);
}

function calculateRefreshCycle(purchaseDate: string | null, refreshCycleYears: number): { yearsRemaining: number; percentRemaining: number } {
    if (!purchaseDate || refreshCycleYears <= 0) {
        return { yearsRemaining: 0, percentRemaining: 0 };
    }

    const purchaseDateObj = new Date(purchaseDate);
    const now = new Date();
    const yearsUsed = (now.getTime() - purchaseDateObj.getTime()) / (1000 * 60 * 60 * 24 * 365);
    const yearsRemaining = Math.max(0, refreshCycleYears - yearsUsed);
    const percentRemaining = Math.max(0, Math.min(100, (yearsRemaining / refreshCycleYears) * 100));

    return { yearsRemaining, percentRemaining };
}

export default function AssetsClient() {
    const { page, limit, search, searchInput, setPage, setLimit, setSearch } = useDataTable();
    const queryClient = useQueryClient();
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [categoryFilter, setCategoryFilter] = useState<string>("all");
    const [barcodeFilter, setBarcodeFilter] = useState<string>("all");
    const [relationFilter, setRelationFilter] = useState<"all" | "parents" | "peripherals">("all");

    const { data: assetsData, isLoading } = useAssets({
        page,
        limit,
        search,
        status: statusFilter,
        categoryId: categoryFilter,
        barcodeStatus: barcodeFilter,
        relationFilter,
    });
    const { data: allAssetsSummary } = useAllAssetsSummary();
    const { data: categories } = useAllAssetCategories();
    const { data: locations } = useLocations();
    const { data: vendorsData } = useVendors();
    const { data: users } = useAllUsers();

    // Modal states
    const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
    const [isViewOpen, setIsViewOpen] = useState(false);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [isQrOpen, setIsQrOpen] = useState(false);
    const [qrCodeData, setQrCodeData] = useState<string>("");

    // Bulk select for print
    const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(new Set());
    const [isBulkLoading, setIsBulkLoading] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    // Form states
    const [formAssetCode, setFormAssetCode] = useState("");
    const [formName, setFormName] = useState("");
    const [formCategoryId, setFormCategoryId] = useState("");
    const [formSerialNumber, setFormSerialNumber] = useState("");
    const [formPurchaseDate, setFormPurchaseDate] = useState("");
    const [formWarrantyExpiry, setFormWarrantyExpiry] = useState("");
    const [formUsefulLife, setFormUsefulLife] = useState("5");
    const [formStatus, setFormStatus] = useState("active");
    const [formOwnershipStatus, setFormOwnershipStatus] = useState("purchase");
    const [formVendorId, setFormVendorId] = useState("");
    const [formLeaseStartDate, setFormLeaseStartDate] = useState("");
    const [formLeaseEndDate, setFormLeaseEndDate] = useState("");
    const [formMonthlyLeaseCost, setFormMonthlyLeaseCost] = useState("");
    const [formLocationId, setFormLocationId] = useState("");
    const [formAssignedTo, setFormAssignedTo] = useState("");
    const [formParentAssetId, setFormParentAssetId] = useState("");
    const [formConnectionNote, setFormConnectionNote] = useState("");
    const [formSyncPeripheralsLocation, setFormSyncPeripheralsLocation] = useState(true);
    const [userPopoverOpen, setUserPopoverOpen] = useState(false);
    const [locationPopoverOpen, setLocationPopoverOpen] = useState(false);
    const [categoryPopoverOpen, setCategoryPopoverOpen] = useState(false);
    const [parentAssetPopoverOpen, setParentAssetPopoverOpen] = useState(false);
    const [attachPeripheralPopoverOpen, setAttachPeripheralPopoverOpen] = useState(false);
    const [attachPeripheralId, setAttachPeripheralId] = useState("");
    const [attachConnectionNote, setAttachConnectionNote] = useState("");
    const [formNotes, setFormNotes] = useState("");
    const [formSpecifications, setFormSpecifications] = useState<Record<string, string>>({});
    const [formImageFile, setFormImageFile] = useState<File | null>(null);
    const [formImagePreview, setFormImagePreview] = useState("");
    const [formImageUrl, setFormImageUrl] = useState("");
    const [formIsBorrowable, setFormIsBorrowable] = useState(false);
    const [formBarcodeStatus, setFormBarcodeStatus] = useState("not_printed");

    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

    const resetForm = () => {
        setFormAssetCode("");
        setFormName("");
        setFormCategoryId("");
        setFormSerialNumber("");
        setFormPurchaseDate("");
        setFormWarrantyExpiry("");
        setFormUsefulLife("5");
        setFormStatus("active");
        setFormOwnershipStatus("purchase");
        setFormVendorId("");
        setFormLeaseStartDate("");
        setFormLeaseEndDate("");
        setFormMonthlyLeaseCost("");
        setFormLocationId("");
        setFormAssignedTo("");
        setFormParentAssetId("");
        setFormConnectionNote("");
        setFormSyncPeripheralsLocation(true);
        setFormNotes("");
        setFormSpecifications({});
        setFormImageFile(null);
        setFormImagePreview("");
        setFormImageUrl("");
        setFormIsBorrowable(false);
        setFormBarcodeStatus("not_printed");
        setMessage(null);
    };

    const handleView = (asset: Asset) => {
        setSelectedAsset(asset);
        setIsViewOpen(true);
    };

    const handleOpenAdd = async () => {
        resetForm();
        // Generate asset code
        const code = await generateAssetCode("AST");
        setFormAssetCode(code);
        setFormBarcodeStatus("not_printed");
        setIsAddOpen(true);
    };

    const handleOpenEdit = (asset: Asset) => {
        setSelectedAsset(asset);
        setFormAssetCode(asset.asset_code);
        setFormName(asset.name);
        setFormCategoryId(asset.category_id || "");
        setFormSerialNumber(asset.serial_number || "");
        setFormPurchaseDate(asset.purchase_date || "");
        setFormWarrantyExpiry(asset.warranty_expiry || "");
        setFormUsefulLife(asset.useful_life_years.toString());
        setFormStatus(asset.status);
        setFormOwnershipStatus(asset.ownership_status || "purchase");
        const assetExtra = asset as unknown as {
            vendor_id?: string | null;
            lease_start_date?: string | null;
            lease_end_date?: string | null;
            monthly_lease_cost?: number | null;
        };
        setFormVendorId(assetExtra.vendor_id || "");
        setFormLeaseStartDate(assetExtra.lease_start_date || "");
        setFormLeaseEndDate(assetExtra.lease_end_date || "");
        setFormMonthlyLeaseCost(
            assetExtra.monthly_lease_cost ? String(assetExtra.monthly_lease_cost) : ""
        );
        setFormLocationId(asset.location_id || "");
        setFormAssignedTo(asset.assigned_to || "");
        setFormParentAssetId(asset.parent_asset_id || "");
        setFormConnectionNote(asset.connection_note || "");
        setFormSyncPeripheralsLocation(true);
        setFormNotes(asset.notes || "");
        setFormSpecifications(asset.specifications || {});
        setFormImageFile(null);
        setFormImagePreview(asset.image_url || "");
        setFormImageUrl(asset.image_url || "");
        setFormIsBorrowable(asset.is_borrowable || false);
        setFormBarcodeStatus(asset.barcode_status || "not_printed");
        setMessage(null);
        setIsEditOpen(true);
    };

    const handleOpenDelete = (asset: Asset) => {
        setSelectedAsset(asset);
        setIsDeleteOpen(true);
    };

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setFormImageFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setFormImagePreview(reader.result as string);
            };
            reader.readAsDataURL(file);
        }
    };

    const handleCreate = () => {
        setMessage(null);
        if (!formAssetCode || !formName) {
            setMessage({ type: "error", text: "Asset code and name are required" });
            return;
        }

        startTransition(async () => {
            let imageUrl = formImageUrl;

            if (formImageFile) {
                const formData = new FormData();
                formData.append("file", formImageFile);
                formData.append("assetId", Date.now().toString());
                const uploadResult = await uploadAssetImage(formData);
                if (!uploadResult.success) {
                    setMessage({ type: "error", text: uploadResult.error || "Upload failed" });
                    return;
                }
                imageUrl = uploadResult.url || "";
            }

            const result = await createAsset({
                asset_code: formAssetCode,
                name: formName,
                category_id: formCategoryId || undefined,
                serial_number: formSerialNumber || undefined,
                purchase_date: formPurchaseDate || undefined,
                warranty_expiry: formWarrantyExpiry || undefined,
                useful_life_years: parseInt(formUsefulLife) || 5,
                status: formStatus,
                ownership_status: formOwnershipStatus,
                vendor_id: formVendorId || null,
                lease_start_date: formLeaseStartDate || null,
                lease_end_date: formLeaseEndDate || null,
                monthly_lease_cost: formMonthlyLeaseCost ? parseFloat(formMonthlyLeaseCost) || 0 : 0,
                location_id: formLocationId || undefined,
                assigned_to: formAssignedTo || undefined,
                parent_asset_id: formParentAssetId || null,
                connection_note: formConnectionNote || null,
                image_url: imageUrl || undefined,
                notes: formNotes || undefined,
                specifications: formSpecifications,
                is_borrowable: formIsBorrowable,
                barcode_status: formBarcodeStatus,
            });

            if (result.success) {
                setMessage({ type: "success", text: "Asset created!" });
                queryClient.invalidateQueries({ queryKey: ["assets"] });
                queryClient.invalidateQueries({ queryKey: ["assets-summary"] });
                setTimeout(() => setIsAddOpen(false), 1000);
            } else {
                setMessage({ type: "error", text: result.error || "Failed" });
            }
        });
    };

    const handleUpdate = () => {
        if (!selectedAsset) return;
        setMessage(null);
        if (!formAssetCode || !formName) {
            setMessage({ type: "error", text: "Asset code and name are required" });
            return;
        }

        startTransition(async () => {
            let imageUrl = formImageUrl;

            if (formImageFile) {
                const formData = new FormData();
                formData.append("file", formImageFile);
                formData.append("assetId", selectedAsset.id);
                const uploadResult = await uploadAssetImage(formData);
                if (!uploadResult.success) {
                    setMessage({ type: "error", text: uploadResult.error || "Upload failed" });
                    return;
                }
                imageUrl = uploadResult.url || "";
            }

            const result = await updateAsset({
                id: selectedAsset.id,
                asset_code: formAssetCode,
                name: formName,
                category_id: formCategoryId || undefined,
                serial_number: formSerialNumber || undefined,
                purchase_date: formPurchaseDate || undefined,
                warranty_expiry: formWarrantyExpiry || undefined,
                useful_life_years: parseInt(formUsefulLife) || 5,
                status: formStatus,
                ownership_status: formOwnershipStatus,
                vendor_id: formVendorId || null,
                lease_start_date: formLeaseStartDate || null,
                lease_end_date: formLeaseEndDate || null,
                monthly_lease_cost: formMonthlyLeaseCost ? parseFloat(formMonthlyLeaseCost) || 0 : 0,
                location_id: formLocationId || undefined,
                assigned_to: formAssignedTo || undefined,
                parent_asset_id: formParentAssetId || null,
                connection_note: formConnectionNote || null,
                sync_peripherals_location:
                    Boolean(selectedAsset.peripherals && selectedAsset.peripherals.length > 0) &&
                    formSyncPeripheralsLocation,
                image_url: imageUrl || undefined,
                notes: formNotes || undefined,
                specifications: formSpecifications,
                is_borrowable: formIsBorrowable,
                barcode_status: formBarcodeStatus,
            });

            if (result.success) {
                setMessage({ type: "success", text: "Asset updated!" });
                queryClient.invalidateQueries({ queryKey: ["assets"] });
                queryClient.invalidateQueries({ queryKey: ["assets-summary"] });
                setTimeout(() => setIsEditOpen(false), 1000);
            } else {
                setMessage({ type: "error", text: result.error || "Failed" });
            }
        });
    };

    const handleDelete = () => {
        if (!selectedAsset) return;
        startTransition(async () => {
            const result = await deleteAsset(selectedAsset.id);
            if (result.success) {
                queryClient.invalidateQueries({ queryKey: ["assets"] });
                setIsDeleteOpen(false);
            }
        });
    };

    const handleUpdateBarcodeStatus = (id: string, status: "printed" | "installed") => {
        startTransition(async () => {
            const result = await updateBarcodeStatus(id, status);
            if (result.success) {
                queryClient.invalidateQueries({ queryKey: ["assets"] });
            }
        });
    };

    const handleAttachPeripheralToSelected = () => {
        if (!selectedAsset || !attachPeripheralId) return;
        startTransition(async () => {
            const res = await setAssetParent(
                attachPeripheralId,
                selectedAsset.id,
                attachConnectionNote || null,
                true
            );
            if (res.success) {
                toast.success("Peripheral berhasil dihubungkan ke aset ini");
                const attachedSummary = allAssetsSummary?.find((a) => a.id === attachPeripheralId);
                if (attachedSummary) {
                    setSelectedAsset((prev) =>
                        prev
                            ? {
                                  ...prev,
                                  peripherals: [
                                      ...(prev.peripherals || []),
                                      {
                                          ...attachedSummary,
                                          connection_note: attachConnectionNote || null,
                                          parent_asset_id: prev.id,
                                      },
                                  ],
                              }
                            : prev
                    );
                }
                setAttachPeripheralId("");
                setAttachConnectionNote("");
                queryClient.invalidateQueries({ queryKey: ["assets"] });
                queryClient.invalidateQueries({ queryKey: ["assets-summary"] });
            } else {
                toast.error(res.error || "Gagal menghubungkan peripheral");
            }
        });
    };

    const handleDetachPeripheral = (peripheralId: string) => {
        startTransition(async () => {
            const res = await setAssetParent(peripheralId, null, null, false);
            if (res.success) {
                toast.success("Tautan peripheral dilepas");
                setSelectedAsset((prev) =>
                    prev
                        ? {
                              ...prev,
                              peripherals: (prev.peripherals || []).filter((p) => p.id !== peripheralId),
                          }
                        : prev
                );
                queryClient.invalidateQueries({ queryKey: ["assets"] });
                queryClient.invalidateQueries({ queryKey: ["assets-summary"] });
            } else {
                toast.error(res.error || "Gagal melepas peripheral");
            }
        });
    };

    const handleInspectRelatedAsset = (assetId: string) => {
        const foundInPage = assetsData?.data?.find((a) => a.id === assetId);
        if (foundInPage) {
            setSelectedAsset(foundInPage);
            return;
        }
        toast.info("Gunakan pencarian kode aset untuk melihat detail lengkap aset tersebut.");
    };

    const handleExportExcel = async () => {
        setIsExporting(true);
        try {
            const allAssets = await getAllAssetsForExport({
                search,
                status: statusFilter,
                categoryId: categoryFilter,
                barcodeStatus: barcodeFilter,
            });

            if (!allAssets || allAssets.length === 0) {
                toast.info("Tidak ada data aset untuk diekspor");
                return;
            }

            const data = allAssets.map((asset, index) => {
                const { yearsRemaining, percentRemaining } = calculateRefreshCycle(
                    asset.purchase_date,
                    asset.useful_life_years
                );
                return {
                    No: index + 1,
                    "Asset Code": asset.asset_code || "-",
                    Name: asset.name || "-",
                    Category: asset.asset_categories?.name || "-",
                    "Serial Number": asset.serial_number || "-",
                    Status: statusLabels[asset.status] || asset.status || "-",
                    "Barcode Status": barcodeStatusLabels[asset.barcode_status] || asset.barcode_status || "-",
                    Location: asset.locations?.name || "-",
                    "Assigned To": asset.profiles?.full_name || "-",
                    "Aset Induk": asset.parent_asset
                        ? `${asset.parent_asset.name} (${asset.parent_asset.asset_code})`
                        : "-",
                    "Catatan Koneksi": asset.connection_note || "-",
                    "Purchase Date": asset.purchase_date || "-",
                    "Refresh Cycle Years": asset.useful_life_years ?? 5,
                    "Years Remaining": yearsRemaining.toFixed(1),
                    "Cycle Remaining %": Math.round(percentRemaining),
                };
            });

            const worksheet = XLSX.utils.json_to_sheet(data);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Assets");

            // Set column widths
            worksheet["!cols"] = [
                { wch: 6 },  // No
                { wch: 18 }, // Asset Code
                { wch: 35 }, // Name
                { wch: 20 }, // Category
                { wch: 20 }, // Serial Number
                { wch: 14 }, // Status
                { wch: 16 }, // Barcode Status
                { wch: 25 }, // Location
                { wch: 25 }, // Assigned To
                { wch: 32 }, // Aset Induk
                { wch: 18 }, // Catatan Koneksi
                { wch: 15 }, // Purchase Date
                { wch: 20 }, // Refresh Cycle Years
                { wch: 18 }, // Years Remaining
                { wch: 18 }, // Cycle Remaining %
            ];

            XLSX.writeFile(workbook, `Assets_${new Date().toISOString().split("T")[0]}.xlsx`);
            toast.success(`Berhasil mengekspor ${data.length} aset`);
        } catch (error) {
            console.error("Export failed:", error);
            toast.error("Gagal mengekspor data aset");
        } finally {
            setIsExporting(false);
        }
    };


    const handleShowQr = async (asset: Asset) => {
        try {
            const res = await fetch(`/api/assets/qr?id=${asset.id}`);
            const json = await res.json();
            if (json.success) {
                setSelectedAsset(asset);
                setQrCodeData(json.data.qrCode);
                setIsQrOpen(true);
            }
        } catch (error) {
            console.error("Failed to generate QR:", error);
        }
    };

    const handlePrintSelected = async () => {
        if (selectedAssetIds.size === 0) return;

        setIsBulkLoading(true);
        try {
            // Fetch ALL details for ALL selected IDs from server
            const assetIds = Array.from(selectedAssetIds);
            const assets = await getAssetsByIds(assetIds);
            
            if (!assets || assets.length === 0) {
                setIsBulkLoading(false);
                return;
            }

            const qrCodes: { name: string; code: string; qr: string; location: string; serial: string }[] = [];

            for (const asset of assets) {
                try {
                    const res = await fetch(`/api/assets/qr?id=${asset.id}`);
                    const json = await res.json();
                    if (json.success) {
                        qrCodes.push({
                            name: asset.name,
                            code: asset.asset_code,
                            qr: json.data.qrCode,
                            location: asset.locations?.name || "No Location",
                            serial: asset.serial_number || "No SN"
                        });

                        // Mark as printed if not already installed
                        if (asset.barcode_status === "not_printed") {
                            await updateBarcodeStatus(asset.id, "printed");
                        }
                    }
                } catch (error) {
                    console.error(`Failed to get QR for ${asset.id}:`, error);
                }
            }

            if (qrCodes.length === 0) {
                setIsBulkLoading(false);
                return;
            }

            // Create print content (A5 Portrait, 3.54x4.175 cm labels)
            const printContent = qrCodes.map((item) => `
                <div style="width: 3.54cm; height: 4.175cm; padding: 0.1cm; box-sizing: border-box; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; page-break-inside: avoid; position: relative; border: 1px dashed #ddd; overflow: hidden; background: white;">
                    <div style="width: 100%; font-size: 6px; font-weight: bold; color: black; text-transform: uppercase; line-height: 1.1; margin-bottom: 1px;">
                        ${item.location !== "No Location" ? item.location : ""}
                    </div>
                    <div style="flex: 1; display: flex; align-items: center; justify-content: center; width: 100%; overflow: hidden;">
                        <img src="${item.qr}" style="width: 100%; height: 100%; object-fit: contain;" />
                    </div>
                    <div style="width: 100%; margin-top: 1px; line-height: 1;">
                        <p style="font-weight: bold; font-size: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 1px; margin: 0;">${item.name}</p>
                        <p style="font-size: 6px; font-family: monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0;">${item.code}</p>
                        <p style="font-size: 5px; color: #666; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0;">SN:${item.serial.substring(0, 12)}</p>
                    </div>
                </div>
            `).join('');

            // Refresh query client to show "Printed" status
            queryClient.invalidateQueries({ queryKey: ["assets"] });

            // Open print window
            const printWindow = window.open('', '_blank');
            if (printWindow) {
                printWindow.document.write(`
                    <!DOCTYPE html>
                    <html>
                    <head>
                        <title>Print QR Labels</title>
                        <style>
                            @media print {
                                @page {
                                    size: A5 portrait; /* 148mm x 210mm */
                                    margin: 0.2in;
                                }
                                body {
                                    print-color-adjust: exact;
                                    -webkit-print-color-adjust: exact;
                                    margin: 0;
                                    padding: 0;
                                    width: 100%;
                                    height: 100%;
                                }
                                .container {
                                    display: flex;
                                    flex-wrap: wrap;
                                    align-content: flex-start;
                                    justify-content: flex-start;
                                    gap: 0;
                                }
                            }
                            /* Screen styles for preview */
                            body { margin: 0; padding: 0.2in; font-family: sans-serif; }
                            .container { display: flex; flex-wrap: wrap; gap: 0; }
                        </style>
                    </head>
                    <body>
                        <div class="container">
                            ${printContent}
                        </div>
                        <script>
                            window.onload = function() {
                                setTimeout(function() {
                                    window.print();
                                    window.close();
                                }, 500);
                            }
                        </script>
                    </body>
                    </html>
                `);
                printWindow.document.close();
                printWindow.focus();
            }
        } catch (error) {
            console.error("Print failed:", error);
        } finally {
            setIsBulkLoading(false);
        }
    };

    const toggleSelectAsset = (assetId: string) => {
        setSelectedAssetIds(prev => {
            const newSet = new Set(prev);
            if (newSet.has(assetId)) {
                newSet.delete(assetId);
            } else {
                newSet.add(assetId);
            }
            return newSet;
        });
    };

    const toggleSelectAll = async () => {
        // If all items on current page are already selected, we might want to deselect all
        const allCurrentSelected = assetsData?.data.every(a => selectedAssetIds.has(a.id));

        if (allCurrentSelected && selectedAssetIds.size > 0) {
            setSelectedAssetIds(new Set());
        } else {
            setIsBulkLoading(true);
            try {
                // Fetch all IDs matching current filters
                const allIds = await getAllAssetIds({
                    search,
                    status: statusFilter,
                    categoryId: categoryFilter,
                    barcodeStatus: barcodeFilter
                });
                setSelectedAssetIds(new Set(allIds));
            } catch (error) {
                console.error("Failed to select all:", error);
            } finally {
                setIsBulkLoading(false);
            }
        }
    };

    const columns: Column<Asset>[] = [
        {
            key: "select",
            header: (
                <input
                    type="checkbox"
                    checked={
                        assetsData?.data &&
                        assetsData.data.length > 0 &&
                        assetsData.data.every((a) => selectedAssetIds.has(a.id)) &&
                        (selectedAssetIds.size === assetsData.totalItems || selectedAssetIds.size > 0)
                    }
                    onChange={toggleSelectAll}
                    disabled={isBulkLoading}
                    className="h-4 w-4 rounded border-gray-300"
                />
            ),
            className: "w-10",
            cell: (asset) => (
                <input
                    type="checkbox"
                    checked={selectedAssetIds.has(asset.id)}
                    onChange={() => toggleSelectAsset(asset.id)}
                    className="h-4 w-4 rounded border-gray-300"
                />
            ),
        },
        {
            key: "asset",
            header: "Asset",
            cell: (asset) => (
                <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10 rounded-lg">
                        <AvatarImage src={asset.image_url || undefined} />
                        <AvatarFallback className="rounded-lg">
                            <Monitor className="h-5 w-5" />
                        </AvatarFallback>
                    </Avatar>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-medium">{asset.name}</p>
                            {asset.peripherals && asset.peripherals.length > 0 && (
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0 gap-1">
                                    <Link2 className="h-3 w-3" />
                                    {asset.peripherals.length} Peripheral
                                </Badge>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">{asset.asset_code}</p>
                        {asset.parent_asset && (
                            <p className="text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1 mt-0.5">
                                <CornerDownRight className="h-3 w-3 shrink-0" />
                                <span className="truncate max-w-[240px]">
                                    {asset.parent_asset.name} ({asset.parent_asset.asset_code})
                                </span>
                            </p>
                        )}
                    </div>
                </div>
            ),
        },
        {
            key: "category",
            header: "Category",
            cell: (asset) => (
                <span className="text-muted-foreground">{asset.asset_categories?.name || "-"}</span>
            ),
        },
        {
            key: "status",
            header: "Status",
            cell: (asset) => (
                <Badge className={statusColors[asset.status]}>
                    {statusLabels[asset.status]}
                </Badge>
            ),
        },
        {
            key: "barcode",
            header: "Barcode",
            cell: (asset) => (
                <Badge variant="outline" className={barcodeStatusColors[asset.barcode_status]}>
                    <QrCode className="mr-1 h-3 w-3" />
                    {barcodeStatusLabels[asset.barcode_status]}
                </Badge>
            ),
        },
        {
            key: "location",
            header: "Location",
            cell: (asset) => (
                <span className="text-muted-foreground">{asset.locations?.name || "-"}</span>
            ),
        },
        {
            key: "refresh_cycle",
            header: "Refresh Cycle",
            cell: (asset) => {
                const { yearsRemaining, percentRemaining } = calculateRefreshCycle(
                    asset.purchase_date,
                    asset.useful_life_years
                );
                const filledBlocks = Math.round(percentRemaining / 10);
                const emptyBlocks = 10 - filledBlocks;
                const progressBar = "\u2588".repeat(filledBlocks) + "\u2591".repeat(emptyBlocks);

                return (
                    <div>
                        <p className="text-sm font-medium">
                            {yearsRemaining > 0
                                ? `${yearsRemaining.toFixed(1)} years left`
                                : "Needs refresh"}
                        </p>
                        <p className="text-xs font-mono text-muted-foreground">
                            [{progressBar}] {Math.round(percentRemaining)}%
                        </p>
                    </div>
                );
            },
        },
        {
            key: "actions",
            header: "",
            className: "w-12",
            cell: (asset) => (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleView(asset)}>
                            <Eye className="mr-2 h-4 w-4" />
                            View
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleOpenEdit(asset)}>
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleOpenDelete(asset)}>
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleShowQr(asset)}>
                            <QrCode className="mr-2 h-4 w-4" />
                            Show QR Code
                        </DropdownMenuItem>
                        {asset.barcode_status !== "installed" && (
                            <DropdownMenuItem onClick={() => handleUpdateBarcodeStatus(asset.id, "installed")}>
                                <Check className="mr-2 h-4 w-4" />
                                Mark as Installed
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            ),
        },
    ];

    return (
        <>
            <div className="flex flex-wrap items-center gap-2 sm:gap-4 mb-4">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-32 sm:w-40">
                        <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All Status</SelectItem>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="maintenance">Maintenance</SelectItem>
                        <SelectItem value="damage">Damage</SelectItem>
                        <SelectItem value="disposed">Disposed</SelectItem>
                    </SelectContent>
                </Select>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                    <SelectTrigger className="w-32 sm:w-40">
                        <SelectValue placeholder="Category" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All Categories</SelectItem>
                        {categories?.map((cat) => (
                            <SelectItem key={cat.id} value={cat.id}>
                                {cat.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Select value={barcodeFilter} onValueChange={setBarcodeFilter}>
                    <SelectTrigger className="w-32 sm:w-40">
                        <SelectValue placeholder="Status Barcode" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Semua Barcode</SelectItem>
                        <SelectItem value="not_printed">Belum Dicetak</SelectItem>
                        <SelectItem value="printed">Sudah Dicetak</SelectItem>
                        <SelectItem value="installed">Terpasang</SelectItem>
                    </SelectContent>
                </Select>

                <Select
                    value={relationFilter}
                    onValueChange={(val) => setRelationFilter(val as "all" | "parents" | "peripherals")}
                >
                    <SelectTrigger className="w-36 sm:w-44">
                        <SelectValue placeholder="Relasi Aset" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Semua Relasi</SelectItem>
                        <SelectItem value="parents">Induk / Mandiri</SelectItem>
                        <SelectItem value="peripherals">Peripheral Terhubung</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            <DataTable
                columns={columns}
                data={assetsData?.data || []}
                isLoading={isLoading}
                searchValue={searchInput}
                onSearchChange={setSearch}
                searchPlaceholder="Search assets or location..."
                page={page}
                totalPages={assetsData?.totalPages || 1}
                totalItems={assetsData?.totalItems}
                onPageChange={setPage}
                limit={limit}
                onLimitChange={setLimit}
                emptyMessage="No assets found."
                toolbarAction={
                    <div className="flex gap-2">
                        {selectedAssetIds.size > 0 && (
                            <Button variant="outline" onClick={handlePrintSelected} size="sm" disabled={isBulkLoading}>
                                {isBulkLoading ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <Printer className="mr-2 h-4 w-4" />
                                )}
                                Print QR ({selectedAssetIds.size})
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            onClick={handleExportExcel}
                            size="sm"
                            className="hidden sm:flex"
                            disabled={isExporting}
                        >
                            {isExporting ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <FileSpreadsheet className="mr-2 h-4 w-4" />
                            )}
                            {isExporting ? "Mengekspor..." : "Export Excel"}
                        </Button>
                        <Button
                            variant="outline"
                            onClick={handleExportExcel}
                            size="icon"
                            className="sm:hidden"
                            disabled={isExporting}
                        >
                            {isExporting ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <FileSpreadsheet className="h-4 w-4" />
                            )}
                        </Button>
                        <Button onClick={handleOpenAdd} size="sm" className="hidden sm:flex">
                            <Plus className="mr-2 h-4 w-4" />Add Asset
                        </Button>
                        <Button onClick={handleOpenAdd} size="icon" className="sm:hidden">
                            <Plus className="h-4 w-4" />
                        </Button>
                    </div>
                }
            />

            {/* View Modal */}
            <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Asset Details</DialogTitle>
                        <DialogDescription>View asset information</DialogDescription>
                    </DialogHeader>
                    {selectedAsset && (
                        <div className="space-y-4 py-4 max-h-[70vh] overflow-y-auto">
                            <div className="flex items-center gap-4">
                                <Avatar className="h-20 w-20 rounded-lg">
                                    <AvatarImage src={selectedAsset.image_url || undefined} />
                                    <AvatarFallback className="rounded-lg">
                                        <Monitor className="h-10 w-10" />
                                    </AvatarFallback>
                                </Avatar>
                                <div>
                                    <h3 className="text-lg font-semibold">{selectedAsset.name}</h3>
                                    <p className="text-muted-foreground">{selectedAsset.asset_code}</p>
                                    <Badge className={statusColors[selectedAsset.status]}>
                                        {statusLabels[selectedAsset.status]}
                                    </Badge>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4 text-sm">
                                <div>
                                    <span className="text-muted-foreground">Category</span>
                                    <p className="font-medium">{selectedAsset.asset_categories?.name || "-"}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Serial Number</span>
                                    <p className="font-medium">{selectedAsset.serial_number || "-"}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Assigned To</span>
                                    <p className="font-medium">{selectedAsset.profiles?.full_name || selectedAsset.profiles?.username || "-"}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Location</span>
                                    <p className="font-medium">{selectedAsset.locations?.name || "-"}</p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Ownership Status</span>
                                    <p className="font-medium capitalize">
                                        {selectedAsset.ownership_status === "purchase" ? "Beli (Purchase)" : selectedAsset.ownership_status === "rent" ? "Sewa (Rent)" : selectedAsset.ownership_status || "-"}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Barcode Status</span>
                                    <div className="mt-0.5">
                                        <Badge variant="outline" className={barcodeStatusColors[selectedAsset.barcode_status] || ""}>
                                            {barcodeStatusLabels[selectedAsset.barcode_status] || selectedAsset.barcode_status}
                                        </Badge>
                                    </div>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Bisa Dipinjam</span>
                                    <p className="font-medium">
                                        {selectedAsset.is_borrowable ? "Ya (Bisa Dipinjam)" : "Tidak"}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-muted-foreground">Tanggal Dibuat</span>
                                    <p className="font-medium">
                                        {selectedAsset.created_at
                                            ? new Date(selectedAsset.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
                                            : "-"}
                                    </p>
                                </div>
                            </div>

                            {/* Dynamic Specifications */}
                            {selectedAsset.specifications && Object.keys(selectedAsset.specifications).length > 0 && (
                                <div className="border-t pt-4">
                                    <h4 className="font-semibold mb-2 text-sm">Spesifikasi Teknis</h4>
                                    <div className="grid grid-cols-2 gap-3 text-sm bg-muted/30 p-3 rounded-lg border">
                                        {Object.entries(selectedAsset.specifications).map(([key, val]) => (
                                            val ? (
                                                <div key={key}>
                                                    <span className="text-xs text-muted-foreground capitalize">{key.replace(/_/g, " ")}</span>
                                                    <p className="font-medium text-xs">{val}</p>
                                                </div>
                                            ) : null
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="border-t pt-4">
                                <h4 className="font-semibold mb-2 text-sm">Financial Info</h4>
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div>
                                        <span className="text-muted-foreground">Purchase Date</span>
                                        <p className="font-medium">
                                            {selectedAsset.purchase_date
                                                ? new Date(selectedAsset.purchase_date).toLocaleDateString("id-ID")
                                                : "-"}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">Refresh Cycle</span>
                                        <p className="font-medium">
                                            {selectedAsset.useful_life_years} years
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">Cycle Remaining</span>
                                        <p className="font-medium text-green-600">
                                            {calculateRefreshCycle(
                                                selectedAsset.purchase_date,
                                                selectedAsset.useful_life_years
                                            ).yearsRemaining.toFixed(1)} years ({Math.round(
                                                calculateRefreshCycle(
                                                    selectedAsset.purchase_date,
                                                    selectedAsset.useful_life_years
                                                ).percentRemaining
                                            )}%)
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">Warranty Expiry</span>
                                        <p className="font-medium">
                                            {selectedAsset.warranty_expiry
                                                ? new Date(selectedAsset.warranty_expiry).toLocaleDateString("id-ID")
                                                : "-"}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">Useful Life</span>
                                        <p className="font-medium">{selectedAsset.useful_life_years} years</p>
                                    </div>
                                </div>
                            </div>

                            {selectedAsset.notes && (
                                <div className="border-t pt-4">
                                    <span className="text-muted-foreground text-sm font-semibold">Notes / Catatan</span>
                                    <p className="mt-1 text-sm bg-muted/40 p-2.5 rounded border">{selectedAsset.notes}</p>
                                </div>
                            )}

                            {/* Parent Asset Link (if this asset is a peripheral) */}
                            {selectedAsset.parent_asset && (
                                <div className="border-t pt-4">
                                    <h4 className="font-semibold mb-2 text-sm flex items-center gap-1.5">
                                        <Link2 className="h-4 w-4 text-blue-500" />
                                        Terhubung ke Aset Induk
                                    </h4>
                                    <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-blue-500/5 border-blue-500/20">
                                        <button
                                            type="button"
                                            onClick={() => handleInspectRelatedAsset(selectedAsset.parent_asset!.id)}
                                            className="text-left hover:underline"
                                        >
                                            <p className="font-medium text-sm">{selectedAsset.parent_asset.name}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {selectedAsset.parent_asset.asset_code}
                                                {selectedAsset.connection_note ? ` • ${selectedAsset.connection_note}` : ""}
                                            </p>
                                        </button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            disabled={isPending}
                                            onClick={() => handleDetachPeripheral(selectedAsset.id)}
                                            title="Lepas tautan dari induk"
                                        >
                                            <Unlink className="h-4 w-4 text-muted-foreground" />
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {/* Connected Peripherals (if this asset is a CPU/host or standalone) */}
                            {!selectedAsset.parent_asset && (
                                <div className="border-t pt-4 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h4 className="font-semibold text-sm flex items-center gap-1.5">
                                            <Link2 className="h-4 w-4 text-primary" />
                                            Peripheral Terhubung ({selectedAsset.peripherals?.length || 0})
                                        </h4>
                                    </div>

                                    {selectedAsset.peripherals && selectedAsset.peripherals.length > 0 ? (
                                        <div className="space-y-2">
                                            {selectedAsset.peripherals.map((peri) => (
                                                <div
                                                    key={peri.id}
                                                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => handleInspectRelatedAsset(peri.id)}
                                                        className="text-left min-w-0 flex-1 hover:underline"
                                                    >
                                                        <p className="font-medium text-sm truncate">{peri.name}</p>
                                                        <p className="text-xs text-muted-foreground">
                                                            {peri.asset_code}
                                                            {peri.asset_categories?.name ? ` • ${peri.asset_categories.name}` : ""}
                                                            {peri.connection_note ? ` • ${peri.connection_note}` : ""}
                                                        </p>
                                                    </button>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {peri.status && (
                                                            <Badge className={statusColors[peri.status] || ""}>
                                                                {statusLabels[peri.status] || peri.status}
                                                            </Badge>
                                                        )}
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7"
                                                            disabled={isPending}
                                                            onClick={() => handleDetachPeripheral(peri.id)}
                                                            title="Lepas tautan peripheral"
                                                        >
                                                            <Unlink className="h-3.5 w-3.5 text-muted-foreground" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">
                                            Belum ada peripheral (Monitor, Printer, UPS, dll.) yang terhubung ke aset ini.
                                        </p>
                                    )}

                                    {/* Quick attach peripheral */}
                                    <div className="pt-2 border-t space-y-2">
                                        <Label className="text-xs text-muted-foreground">
                                            Hubungkan Peripheral ke Aset Ini
                                        </Label>
                                        <div className="flex flex-col sm:flex-row gap-2">
                                            <Popover
                                                open={attachPeripheralPopoverOpen}
                                                onOpenChange={setAttachPeripheralPopoverOpen}
                                            >
                                                <PopoverTrigger asChild>
                                                    <Button
                                                        variant="outline"
                                                        role="combobox"
                                                        size="sm"
                                                        className="flex-1 justify-between font-normal"
                                                    >
                                                        <span className="truncate">
                                                            {attachPeripheralId
                                                                ? (() => {
                                                                      const found = allAssetsSummary?.find(
                                                                          (a) => a.id === attachPeripheralId
                                                                      );
                                                                      return found
                                                                          ? `${found.name} (${found.asset_code})`
                                                                          : "Peripheral dipilih";
                                                                  })()
                                                                : "Pilih peripheral..."}
                                                        </span>
                                                        <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-72 p-0" align="start">
                                                    <Command>
                                                        <CommandInput placeholder="Cari nama/kode aset..." />
                                                        <CommandList className="max-h-48 overflow-y-auto touch-pan-y overscroll-contain">
                                                            <CommandEmpty>Aset tidak ditemukan.</CommandEmpty>
                                                            <CommandGroup>
                                                                {allAssetsSummary
                                                                    ?.filter(
                                                                        (a) =>
                                                                            a.id !== selectedAsset.id &&
                                                                            a.parent_asset_id !== selectedAsset.id
                                                                    )
                                                                    .map((cand) => (
                                                                        <CommandItem
                                                                            key={cand.id}
                                                                            value={`${cand.name} ${cand.asset_code} ${cand.locations?.name || ""}`}
                                                                            onSelect={() => {
                                                                                setAttachPeripheralId(cand.id);
                                                                                setAttachPeripheralPopoverOpen(false);
                                                                            }}
                                                                        >
                                                                            <Check
                                                                                className={`mr-2 h-3.5 w-3.5 ${
                                                                                    attachPeripheralId === cand.id
                                                                                        ? "opacity-100"
                                                                                        : "opacity-0"
                                                                                }`}
                                                                            />
                                                                            <div className="min-w-0">
                                                                                <p className="text-xs font-medium truncate">
                                                                                    {cand.name}
                                                                                </p>
                                                                                <p className="text-[11px] text-muted-foreground">
                                                                                    {cand.asset_code}
                                                                                    {cand.locations?.name ? ` • ${cand.locations.name}` : ""}
                                                                                </p>
                                                                            </div>
                                                                        </CommandItem>
                                                                    ))}
                                                            </CommandGroup>
                                                        </CommandList>
                                                    </Command>
                                                </PopoverContent>
                                            </Popover>
                                            <Input
                                                placeholder="Port/Catatan (mis. HDMI)"
                                                value={attachConnectionNote}
                                                onChange={(e) => setAttachConnectionNote(e.target.value)}
                                                className="h-8 sm:w-36 text-xs"
                                            />
                                            <Button
                                                size="sm"
                                                disabled={!attachPeripheralId || isPending}
                                                onClick={handleAttachPeripheralToSelected}
                                                className="h-8"
                                            >
                                                <Plus className="h-3.5 w-3.5 mr-1" />
                                                Hubungkan
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Add/Edit Modal */}
            <Dialog open={isAddOpen || isEditOpen} onOpenChange={(open) => {
                if (!open) {
                    setIsAddOpen(false);
                    setIsEditOpen(false);
                }
            }}>
                <DialogContent className="sm:max-w-2xl max-w-[95vw] mx-auto">
                    <DialogHeader>
                        <DialogTitle>{isEditOpen ? "Edit Asset" : "Add New Asset"}</DialogTitle>
                        <DialogDescription>
                            {isEditOpen ? "Update asset details" : "Create a new asset"}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4 max-h-[70vh] overflow-y-auto overflow-x-hidden px-1">
                        {message && (
                            <div className={`rounded-md p-3 text-sm ${message.type === "success" ? "bg-green-500/10 text-green-600" : "bg-destructive/10 text-destructive"}`}>
                                {message.text}
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Asset Code *</Label>
                                <Input
                                    value={formAssetCode}
                                    onChange={(e) => setFormAssetCode(e.target.value)}
                                    placeholder="AST-2024-0001"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Category</Label>
                                <Popover open={categoryPopoverOpen} onOpenChange={setCategoryPopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            role="combobox"
                                            aria-expanded={categoryPopoverOpen}
                                            className="w-full justify-between font-normal"
                                        >
                                            {formCategoryId
                                                ? categories?.find((c) => c.id === formCategoryId)?.name ||
                                                "Selected Category"
                                                : "Select category..."}
                                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-full p-0" align="start">
                                        <Command>
                                            <CommandInput placeholder="Search category..." />
                                            <CommandList className="max-h-48 overflow-y-auto touch-pan-y overscroll-contain">
                                                <CommandEmpty>No category found.</CommandEmpty>
                                                <CommandGroup>
                                                    <CommandItem
                                                        value="__none__"
                                                        onSelect={() => {
                                                            setFormCategoryId("");
                                                            setCategoryPopoverOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={`mr-2 h-4 w-4 ${formCategoryId === "" ? "opacity-100" : "opacity-0"}`}
                                                        />
                                                        None
                                                    </CommandItem>
                                                    {categories?.map((cat) => (
                                                        <CommandItem
                                                            key={cat.id}
                                                            value={cat.name}
                                                            onSelect={() => {
                                                                setFormCategoryId(cat.id);
                                                                setCategoryPopoverOpen(false);
                                                            }}
                                                        >
                                                            <Check
                                                                className={`mr-2 h-4 w-4 ${formCategoryId === cat.id ? "opacity-100" : "opacity-0"}`}
                                                            />
                                                            {cat.name}
                                                        </CommandItem>
                                                    ))}
                                                </CommandGroup>
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>Name *</Label>
                            <Input
                                value={formName}
                                onChange={(e) => setFormName(e.target.value)}
                                placeholder="e.g., Laptop Dell Latitude 5520"
                            />
                        </div>
                        {/* Row 1: Serial Number + Status */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Serial Number</Label>
                                <Input
                                    value={formSerialNumber}
                                    onChange={(e) => setFormSerialNumber(e.target.value)}
                                    placeholder="S/N"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Status</Label>
                                <Select value={formStatus} onValueChange={setFormStatus}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="active">Active</SelectItem>
                                        <SelectItem value="maintenance">Maintenance</SelectItem>
                                        <SelectItem value="damage">Damage</SelectItem>
                                        <SelectItem value="disposed">Disposed</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        {/* Row 1.5: Ownership Status */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Status Kepemilikan</Label>
                                <Select value={formOwnershipStatus} onValueChange={setFormOwnershipStatus}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="purchase">Beli</SelectItem>
                                        <SelectItem value="rent">Sewa</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label>Bisa Dipinjam</Label>
                                <div className="flex items-center gap-2 pt-2">
                                    <input
                                        type="checkbox"
                                        id="is_borrowable"
                                        checked={formIsBorrowable}
                                        onChange={(e) => setFormIsBorrowable(e.target.checked)}
                                        className="h-4 w-4 rounded border-gray-300"
                                    />
                                    <label htmlFor="is_borrowable" className="text-sm text-muted-foreground">
                                        Asset ini bisa dipinjam oleh unit lain
                                    </label>
                                </div>
                            </div>
                        </div>

                        {/* Row 1.5b: Vendor & Lease Details (when Sewa) */}
                        {formOwnershipStatus === "rent" && (
                            <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-3 space-y-3">
                                <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                                    Informasi Vendor & Kontrak Sewa
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <Label>Vendor Penyewa</Label>
                                        <Select
                                            value={formVendorId || "none"}
                                            onValueChange={(v) => setFormVendorId(v === "none" ? "" : v)}
                                        >
                                            <SelectTrigger>
                                                <SelectValue placeholder="Pilih vendor..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="none">-- Pilih Vendor --</SelectItem>
                                                {(vendorsData || []).map((v) => (
                                                    <SelectItem key={v.id} value={v.id}>
                                                        {v.name}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Biaya Sewa / Bulan (Rp)</Label>
                                        <Input
                                            type="number"
                                            min={0}
                                            placeholder="0"
                                            value={formMonthlyLeaseCost}
                                            onChange={(e) => setFormMonthlyLeaseCost(e.target.value)}
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Tanggal Mulai Sewa</Label>
                                        <Input
                                            type="date"
                                            value={formLeaseStartDate}
                                            onChange={(e) => setFormLeaseStartDate(e.target.value)}
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Tanggal Berakhir Sewa</Label>
                                        <Input
                                            type="date"
                                            value={formLeaseEndDate}
                                            onChange={(e) => setFormLeaseEndDate(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Row 1.6: Barcode Status (FORMS) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Status Pemasangan Barcode</Label>
                                <Select value={formBarcodeStatus} onValueChange={setFormBarcodeStatus}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="not_printed">Belum Dicetak</SelectItem>
                                        <SelectItem value="printed">Sudah Dicetak</SelectItem>
                                        <SelectItem value="installed">Terpasang</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        {/* Dynamic Specification Fields based on Category */}
                        {formCategoryId && categories?.find(c => c.id === formCategoryId) && (
                            <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
                                <h4 className="font-medium text-sm">Spesifikasi {categories.find(c => c.id === formCategoryId)?.name}</h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    {getSpecTemplate(categories.find(c => c.id === formCategoryId)?.name || "").map((field: SpecField) => (
                                        <div key={field.key} className="space-y-2">
                                            <Label>{field.label}</Label>
                                            {field.type === "select" ? (
                                                <Select
                                                    value={formSpecifications[field.key] || ""}
                                                    onValueChange={(val) => setFormSpecifications(prev => ({ ...prev, [field.key]: val }))}
                                                >
                                                    <SelectTrigger>
                                                        <SelectValue placeholder={`Pilih ${field.label}`} />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {field.options?.map(opt => (
                                                            <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            ) : (
                                                <Input
                                                    value={formSpecifications[field.key] || ""}
                                                    onChange={(e) => setFormSpecifications(prev => ({ ...prev, [field.key]: e.target.value }))}
                                                    placeholder={field.placeholder}
                                                />
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Row 2: Purchase Date + Purchase Price */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Purchase Date</Label>
                                <Input
                                    type="date"
                                    value={formPurchaseDate}
                                    onChange={(e) => setFormPurchaseDate(e.target.value)}
                                    className="w-full min-w-0 [&::-webkit-calendar-picker-indicator]:opacity-100"
                                />
                            </div>
                        </div>

                        {/* Row 3: Warranty Expiry + Useful Life */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Warranty Expiry</Label>
                                <Input
                                    type="date"
                                    value={formWarrantyExpiry}
                                    onChange={(e) => setFormWarrantyExpiry(e.target.value)}
                                    className="w-full min-w-0 [&::-webkit-calendar-picker-indicator]:opacity-100"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Useful Life (years)</Label>
                                <Input
                                    type="number"
                                    value={formUsefulLife}
                                    onChange={(e) => setFormUsefulLife(e.target.value)}
                                    placeholder="5"
                                />
                            </div>
                        </div>

                        {/* Row 4: Assigned To (searchable) + Location */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Assigned To</Label>
                                <Popover open={userPopoverOpen} onOpenChange={setUserPopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            role="combobox"
                                            aria-expanded={userPopoverOpen}
                                            className="w-full justify-between font-normal"
                                        >
                                            {formAssignedTo
                                                ? users?.find((u) => u.id === formAssignedTo)?.full_name ||
                                                users?.find((u) => u.id === formAssignedTo)?.username ||
                                                "Selected User"
                                                : "Select user..."}
                                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-full p-0" align="start">
                                        <Command>
                                            <CommandInput placeholder="Search user..." />
                                            <CommandList className="max-h-48 overflow-y-auto touch-pan-y overscroll-contain">
                                                <CommandEmpty>No user found.</CommandEmpty>
                                                <CommandGroup>
                                                    <CommandItem
                                                        value="__none__"
                                                        onSelect={() => {
                                                            setFormAssignedTo("");
                                                            setUserPopoverOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={`mr-2 h-4 w-4 ${formAssignedTo === "" ? "opacity-100" : "opacity-0"
                                                                }`}
                                                        />
                                                        None
                                                    </CommandItem>
                                                    {users?.map((user) => (
                                                        <CommandItem
                                                            key={user.id}
                                                            value={user.full_name || user.username || user.id}
                                                            onSelect={() => {
                                                                setFormAssignedTo(user.id);
                                                                setUserPopoverOpen(false);
                                                            }}
                                                        >
                                                            <Check
                                                                className={`mr-2 h-4 w-4 ${formAssignedTo === user.id ? "opacity-100" : "opacity-0"
                                                                    }`}
                                                            />
                                                            {user.full_name || user.username || "Unknown User"}
                                                        </CommandItem>
                                                    ))}
                                                </CommandGroup>
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                            </div>
                            <div className="space-y-2">
                                <Label>Location</Label>
                                <Popover open={locationPopoverOpen} onOpenChange={setLocationPopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            role="combobox"
                                            aria-expanded={locationPopoverOpen}
                                            className="w-full justify-between font-normal"
                                        >
                                            {formLocationId
                                                ? locations?.find((l) => l.id === formLocationId)?.name ||
                                                "Selected Location"
                                                : "Select location..."}
                                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-full p-0" align="start">
                                        <Command>
                                            <CommandInput placeholder="Search location..." />
                                            <CommandList className="max-h-48 overflow-y-auto touch-pan-y overscroll-contain">
                                                <CommandEmpty>No location found.</CommandEmpty>
                                                <CommandGroup>
                                                    <CommandItem
                                                        value="__none__"
                                                        onSelect={() => {
                                                            setFormLocationId("");
                                                            setLocationPopoverOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={`mr-2 h-4 w-4 ${formLocationId === "" ? "opacity-100" : "opacity-0"
                                                                }`}
                                                        />
                                                        None
                                                    </CommandItem>
                                                    {locations?.map((loc) => (
                                                        <CommandItem
                                                            key={loc.id}
                                                            value={loc.name}
                                                            onSelect={() => {
                                                                setFormLocationId(loc.id);
                                                                setLocationPopoverOpen(false);
                                                            }}
                                                        >
                                                            <Check
                                                                className={`mr-2 h-4 w-4 ${formLocationId === loc.id ? "opacity-100" : "opacity-0"
                                                                    }`}
                                                            />
                                                            {loc.name}
                                                        </CommandItem>
                                                    ))}
                                                </CommandGroup>
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                            </div>
                        </div>

                        {/* Row 5: Parent Asset (CPU / Komputer Induk) + Connection Note */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label>Terhubung ke Aset Induk (Opsional)</Label>
                                <Popover open={parentAssetPopoverOpen} onOpenChange={setParentAssetPopoverOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            variant="outline"
                                            role="combobox"
                                            aria-expanded={parentAssetPopoverOpen}
                                            className="w-full justify-between font-normal"
                                        >
                                            <span className="truncate">
                                                {formParentAssetId
                                                    ? (() => {
                                                          const parent = allAssetsSummary?.find(
                                                              (a) => a.id === formParentAssetId
                                                          );
                                                          return parent
                                                              ? `${parent.name} (${parent.asset_code})`
                                                              : selectedAsset?.parent_asset
                                                                ? `${selectedAsset.parent_asset.name} (${selectedAsset.parent_asset.asset_code})`
                                                                : "Aset induk dipilih";
                                                      })()
                                                    : "Tidak ada (Aset Induk / Mandiri)"}
                                            </span>
                                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-80 p-0" align="start">
                                        <Command>
                                            <CommandInput placeholder="Cari CPU / Komputer induk..." />
                                            <CommandList className="max-h-52 overflow-y-auto touch-pan-y overscroll-contain">
                                                <CommandEmpty>Aset tidak ditemukan.</CommandEmpty>
                                                <CommandGroup>
                                                    <CommandItem
                                                        value="__none__"
                                                        onSelect={() => {
                                                            setFormParentAssetId("");
                                                            setFormConnectionNote("");
                                                            setParentAssetPopoverOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            className={`mr-2 h-4 w-4 ${
                                                                formParentAssetId === "" ? "opacity-100" : "opacity-0"
                                                            }`}
                                                        />
                                                        Tidak ada (Aset Induk / Mandiri)
                                                    </CommandItem>
                                                    {allAssetsSummary
                                                        ?.filter((a) => !isEditOpen || a.id !== selectedAsset?.id)
                                                        .slice()
                                                        .sort((a, b) => {
                                                            const aSameLoc = formLocationId && a.location_id === formLocationId ? 0 : 1;
                                                            const bSameLoc = formLocationId && b.location_id === formLocationId ? 0 : 1;
                                                            return aSameLoc - bSameLoc;
                                                        })
                                                        .map((cand) => (
                                                            <CommandItem
                                                                key={cand.id}
                                                                value={`${cand.name} ${cand.asset_code} ${cand.locations?.name || ""}`}
                                                                onSelect={() => {
                                                                    setFormParentAssetId(cand.id);
                                                                    if (cand.location_id && !formLocationId) {
                                                                        setFormLocationId(cand.location_id);
                                                                    }
                                                                    if (cand.assigned_to && !formAssignedTo) {
                                                                        setFormAssignedTo(cand.assigned_to);
                                                                    }
                                                                    setParentAssetPopoverOpen(false);
                                                                }}
                                                            >
                                                                <Check
                                                                    className={`mr-2 h-4 w-4 ${
                                                                        formParentAssetId === cand.id
                                                                            ? "opacity-100"
                                                                            : "opacity-0"
                                                                    }`}
                                                                />
                                                                <div className="min-w-0">
                                                                    <p className="text-sm truncate">{cand.name}</p>
                                                                    <p className="text-xs text-muted-foreground">
                                                                        {cand.asset_code}
                                                                        {cand.locations?.name ? ` • ${cand.locations.name}` : ""}
                                                                    </p>
                                                                </div>
                                                            </CommandItem>
                                                        ))}
                                                </CommandGroup>
                                            </CommandList>
                                        </Command>
                                    </PopoverContent>
                                </Popover>
                            </div>
                            <div className="space-y-2">
                                <Label>Catatan Koneksi / Port</Label>
                                <Input
                                    value={formConnectionNote}
                                    onChange={(e) => setFormConnectionNote(e.target.value)}
                                    placeholder="Contoh: HDMI 1, USB, Display Utama"
                                    disabled={!formParentAssetId}
                                />
                            </div>
                        </div>

                        {isEditOpen && selectedAsset?.peripherals && selectedAsset.peripherals.length > 0 && (
                            <div className="flex items-center space-x-2 rounded-md border p-3 bg-muted/30">
                                <input
                                    id="sync-peripherals-loc"
                                    type="checkbox"
                                    checked={formSyncPeripheralsLocation}
                                    onChange={(e) => setFormSyncPeripheralsLocation(e.target.checked)}
                                    className="h-4 w-4 rounded border-gray-300"
                                />
                                <Label htmlFor="sync-peripherals-loc" className="text-xs font-normal cursor-pointer">
                                    Ikut perbarui lokasi {selectedAsset.peripherals.length} peripheral yang terhubung dengan aset ini
                                </Label>
                            </div>
                        )}

                        <div className="space-y-2">
                            <Label>Image</Label>
                            <div className="flex items-center gap-4">
                                <Avatar className="h-16 w-16 rounded-lg">
                                    <AvatarImage src={formImagePreview || undefined} />
                                    <AvatarFallback className="rounded-lg">
                                        <Monitor className="h-8 w-8" />
                                    </AvatarFallback>
                                </Avatar>
                                <div className="flex gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => document.getElementById("assetImageInput")?.click()}
                                    >
                                        <Upload className="mr-2 h-4 w-4" />
                                        Upload
                                    </Button>
                                    {formImagePreview && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => {
                                                setFormImageFile(null);
                                                setFormImagePreview("");
                                            }}
                                        >
                                            <X className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                                <input
                                    id="assetImageInput"
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={handleImageChange}
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>Notes</Label>
                            <Textarea
                                value={formNotes}
                                onChange={(e) => setFormNotes(e.target.value)}
                                placeholder="Additional notes..."
                                rows={3}
                            />
                        </div>

                        <div className="flex justify-end gap-2 pt-4">
                            <Button variant="outline" onClick={() => {
                                setIsAddOpen(false);
                                setIsEditOpen(false);
                            }}>
                                Cancel
                            </Button>
                            <Button onClick={isEditOpen ? handleUpdate : handleCreate} disabled={isPending}>
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {isEditOpen ? "Update" : "Create"}
                            </Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete Modal */}
            <AlertDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Asset</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete &quot;{selectedAsset?.name}&quot;? This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            disabled={isPending}
                        >
                            {isPending ? "Deleting..." : "Delete"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* QR Code Modal */}
            <Dialog open={isQrOpen} onOpenChange={setIsQrOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>QR Code</DialogTitle>
                        <DialogDescription>
                            Scan this QR code to view asset details
                        </DialogDescription>
                    </DialogHeader>
                    {selectedAsset && qrCodeData && (
                        <div className="flex flex-col items-center gap-4 py-4">
                            <img
                                src={qrCodeData}
                                alt={`QR code for ${selectedAsset.name}`}
                                className="w-48 h-48"
                            />
                            <div className="text-center">
                                <p className="font-semibold">{selectedAsset.name}</p>
                                <p className="text-sm text-muted-foreground font-mono">{selectedAsset.asset_code}</p>
                            </div>
                            <div className="flex gap-2">
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        const printContent = `
                                            <div style="width: 6cm; height: 6cm; padding: 0.5cm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; box-sizing: border-box;">
                                                <img src="${qrCodeData}" style="width: 4cm; height: 4cm;" />
                                                <div style="margin-top: 0.3cm;">
                                                    <p style="font-weight: bold; font-size: 10px; margin: 0;">${selectedAsset.name}</p>
                                                    <p style="font-size: 9px; color: #666; margin: 0; font-family: monospace;">${selectedAsset.asset_code}</p>
                                                </div>
                                            </div>
                                        `;
                                        const printWindow = window.open('', '_blank');
                                        if (printWindow) {
                                            printWindow.document.write(`
                                                <!DOCTYPE html>
                                                <html>
                                                <head>
                                                    <title>Print QR Label</title>
                                                    <style>
                                                        @page { size: 6cm 6cm; margin: 0; }
                                                        body { margin: 0; padding: 0; }
                                                    </style>
                                                </head>
                                                <body>${printContent}</body>
                                                </html>
                                            `);
                                            printWindow.document.close();
                                            printWindow.focus();
                                            setTimeout(() => {
                                                printWindow.print();
                                                printWindow.close();
                                            }, 250);
                                        }
                                    }}
                                >
                                    <Printer className="mr-2 h-4 w-4" />
                                    Print Label
                                </Button>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
