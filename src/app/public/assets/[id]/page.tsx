import { createAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Monitor, MapPin, User, Calendar, Tag, Info, Wrench, Link2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { PublicAssetActions } from "./_components/public-asset-actions";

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

const maintenanceTypeLabels: Record<string, string> = {
    repair: "Repair",
    upgrade: "Upgrade",
    cleaning: "Cleaning",
    inspection: "Inspection",
};

type PageProps = {
    params: Promise<{ id: string }>;
};

export default async function PublicAssetPage({ params }: PageProps) {
    const { id } = await params;
    // Use admin client to bypass RLS since this is a public page
    const supabase = createAdminClient();

    const { data: asset, error } = await supabase
        .from("assets")
        .select(`
            *,
            asset_categories(name),
            locations(name),
            profiles:assigned_to(full_name, username)
        `)
        .eq("id", id)
        .single();

    if (error || !asset) {
        notFound();
    }

    // Fetch maintenance history + parent/peripheral relations + active vendors in parallel
    const assetUnit = asset.unit_scope === "ipsrs" ? "ipsrs" : "simrs";
    const [{ data: maintenanceHistory }, { data: parentAsset }, { data: peripherals }, { data: vendorsList }] = await Promise.all([
        supabase
            .from("asset_maintenance")
            .select(`
                id,
                type,
                description,
                cost,
                performed_at,
                performed_by,
                verification_status,
                before_photo_url,
                after_photo_url,
                created_at
            `)
            .eq("asset_id", id)
            .order("performed_at", { ascending: false })
            .limit(10),
        asset.parent_asset_id
            ? supabase
                .from("assets")
                .select("id, asset_code, name, status")
                .eq("id", asset.parent_asset_id)
                .single()
            : Promise.resolve({ data: null }),
        supabase
            .from("assets")
            .select("id, asset_code, name, status, connection_note, asset_categories(name)")
            .eq("parent_asset_id", id)
            .order("name", { ascending: true }),
        supabase
            .from("vendors")
            .select("id, name")
            .eq("unit_scope", assetUnit)
            .eq("is_active", true)
            .order("name", { ascending: true }),
    ]);

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 p-4 sm:p-8">
            <div className="max-w-2xl mx-auto space-y-4">
                <Card className="bg-white/10 backdrop-blur-lg border-white/20 text-white">
                    <CardHeader className="text-center border-b border-white/10 pb-6">
                        <div className="mx-auto mb-4">
                            {asset.image_url ? (
                                <Image
                                    src={asset.image_url}
                                    alt={asset.name}
                                    width={120}
                                    height={120}
                                    className="rounded-xl object-cover"
                                />
                            ) : (
                                <div className="w-24 h-24 rounded-xl bg-white/10 flex items-center justify-center mx-auto">
                                    <Monitor className="h-12 w-12 text-white/50" />
                                </div>
                            )}
                        </div>
                        <CardTitle className="text-2xl font-bold">{asset.name}</CardTitle>
                        <p className="text-white/60 font-mono">{asset.asset_code}</p>
                        <div className="flex items-center justify-center gap-2 mt-2 flex-wrap">
                            <Badge className={statusColors[asset.status]}>
                                {statusLabels[asset.status]}
                            </Badge>
                            <Badge
                                className={
                                    asset.ownership_status === "rent"
                                        ? "bg-blue-500/20 text-blue-200 border border-blue-400/30"
                                        : "bg-white/10 text-white/80 border border-white/20"
                                }
                            >
                                {asset.ownership_status === "rent" ? "Aset Sewa" : "Aset Beli"}
                            </Badge>
                        </div>
                    </CardHeader>
                    <CardContent className="pt-6 space-y-4">
                        <div className="grid gap-4">
                            {/* Category */}
                            <div className="flex items-center gap-3 text-white/80">
                                <Tag className="h-5 w-5 text-white/50" />
                                <div>
                                    <p className="text-xs text-white/50">Category</p>
                                    <p className="font-medium">{asset.asset_categories?.name || "-"}</p>
                                </div>
                            </div>

                            {/* Serial Number */}
                            {asset.serial_number && (
                                <div className="flex items-center gap-3 text-white/80">
                                    <Info className="h-5 w-5 text-white/50" />
                                    <div>
                                        <p className="text-xs text-white/50">Serial Number</p>
                                        <p className="font-medium font-mono">{asset.serial_number}</p>
                                    </div>
                                </div>
                            )}

                            {/* Location */}
                            <div className="flex items-center gap-3 text-white/80">
                                <MapPin className="h-5 w-5 text-white/50" />
                                <div>
                                    <p className="text-xs text-white/50">Location</p>
                                    <p className="font-medium">{asset.locations?.name || "-"}</p>
                                </div>
                            </div>

                            {/* Assigned To */}
                            <div className="flex items-center gap-3 text-white/80">
                                <User className="h-5 w-5 text-white/50" />
                                <div>
                                    <p className="text-xs text-white/50">Assigned To</p>
                                    <p className="font-medium">{asset.profiles?.full_name || asset.profiles?.username || "-"}</p>
                                </div>
                            </div>

                            {/* Purchase Date */}
                            {asset.purchase_date && (
                                <div className="flex items-center gap-3 text-white/80">
                                    <Calendar className="h-5 w-5 text-white/50" />
                                    <div>
                                        <p className="text-xs text-white/50">Purchase Date</p>
                                        <p className="font-medium">
                                            {new Date(asset.purchase_date).toLocaleDateString("id-ID", {
                                                day: "numeric",
                                                month: "long",
                                                year: "numeric"
                                            })}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* Specifications */}
                            {asset.specifications && Object.keys(asset.specifications).length > 0 && (
                                <div className="border-t border-white/10 pt-4 mt-4">
                                    <h3 className="font-semibold mb-3 text-white/80">Specifications</h3>
                                    <div className="grid gap-2">
                                        {Object.entries(asset.specifications).map(([key, value]) => (
                                            <div key={key} className="flex justify-between text-sm">
                                                <span className="text-white/50 capitalize">{key.replace(/_/g, " ")}</span>
                                                <span className="text-white/80 font-medium">{value as string}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Notes */}
                        {asset.notes && (
                            <div className="border-t border-white/10 pt-4">
                                <p className="text-xs text-white/50 mb-1">Notes</p>
                                <p className="text-white/80 text-sm">{asset.notes}</p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Parent Asset (if this asset is a peripheral) */}
                {parentAsset && (
                    <Card className="bg-white/10 backdrop-blur-lg border-white/20 text-white">
                        <CardHeader className="border-b border-white/10 pb-4">
                            <CardTitle className="text-lg flex items-center gap-2">
                                <Link2 className="h-5 w-5" />
                                Terhubung ke Perangkat Induk
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="pt-4">
                            <Link
                                href={`/public/assets/${parentAsset.id}`}
                                className="flex items-center justify-between p-3 rounded-lg bg-white/5 hover:bg-white/10 transition-colors border border-white/10"
                            >
                                <div>
                                    <p className="font-semibold">{parentAsset.name}</p>
                                    <p className="text-xs text-white/60 font-mono">
                                        {parentAsset.asset_code}
                                        {asset.connection_note ? ` • ${asset.connection_note}` : ""}
                                    </p>
                                </div>
                                <Badge className={statusColors[parentAsset.status] || ""}>
                                    {statusLabels[parentAsset.status] || parentAsset.status}
                                </Badge>
                            </Link>
                        </CardContent>
                    </Card>
                )}

                {/* Connected Peripherals */}
                {peripherals && peripherals.length > 0 && (
                    <Card className="bg-white/10 backdrop-blur-lg border-white/20 text-white">
                        <CardHeader className="border-b border-white/10 pb-4">
                            <CardTitle className="text-lg flex items-center gap-2">
                                <Link2 className="h-5 w-5" />
                                Peripheral Terhubung ({peripherals.length})
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="pt-4">
                            <div className="space-y-2.5">
                                {peripherals.map((peri: any) => (
                                    <Link
                                        key={peri.id}
                                        href={`/public/assets/${peri.id}`}
                                        className="flex items-center justify-between p-3 rounded-lg bg-white/5 hover:bg-white/10 transition-colors border border-white/10"
                                    >
                                        <div>
                                            <p className="font-medium text-sm">{peri.name}</p>
                                            <p className="text-xs text-white/60 font-mono">
                                                {peri.asset_code}
                                                {peri.asset_categories?.name ? ` • ${peri.asset_categories.name}` : ""}
                                                {peri.connection_note ? ` • ${peri.connection_note}` : ""}
                                            </p>
                                        </div>
                                        <Badge className={statusColors[peri.status] || ""}>
                                            {statusLabels[peri.status] || peri.status}
                                        </Badge>
                                    </Link>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Public QR Actions: Report Issue & Third-Party Vendor Maintenance */}
                <PublicAssetActions
                    assetId={asset.id}
                    assetName={asset.name}
                    ownershipStatus={asset.ownership_status || "purchase"}
                    defaultVendorId={asset.vendor_id || null}
                    vendors={(vendorsList || []) as { id: string; name: string }[]}
                />

                {/* Maintenance History */}
                {maintenanceHistory && maintenanceHistory.length > 0 && (
                    <Card className="bg-white/10 backdrop-blur-lg border-white/20 text-white">
                        <CardHeader className="border-b border-white/10 pb-4">
                            <CardTitle className="text-lg flex items-center gap-2">
                                <Wrench className="h-5 w-5" />
                                Maintenance History
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="pt-4">
                            <div className="space-y-3">
                                {maintenanceHistory.map((m) => (
                                    <div key={m.id} className="border-b border-white/10 pb-3 last:border-0">
                                        <div className="flex justify-between items-start">
                                            <div>
                                                <Badge variant="outline" className="text-white/80 border-white/30 mb-1">
                                                    {maintenanceTypeLabels[m.type] || m.type}
                                                </Badge>
                                                <p className="text-sm text-white/80">{m.description || "-"}</p>
                                            </div>
                                            {m.cost && m.cost > 0 && (
                                                <span className="text-sm text-yellow-400 font-medium">
                                                    Rp {m.cost.toLocaleString("id-ID")}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-4 mt-2 text-xs text-white/50">
                                            <span>
                                                {new Date(m.performed_at).toLocaleDateString("id-ID", {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric"
                                                })}
                                            </span>
                                            {m.performed_by && (
                                                <span>by {m.performed_by}</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                )}

                <p className="text-center text-white/40 text-xs mt-4">
                    SI-Mantap - Asset Management System
                </p>
            </div>
        </div>
    );
}
