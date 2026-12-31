import Link from "next/link";
import { Tv } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { UNIT_META } from "@/lib/unit-scope";
import { getDecisionDashboardData } from "./actions";
import SlaLegendBanner from "./_components/sla-legend-banner";
import ActionCenter from "./_components/action-center";
import HelpdeskInsights from "./_components/helpdesk-insights";
import AssetLifecycle from "./_components/asset-lifecycle";
import ProcurementRecommendations from "./_components/procurement-recommendations";
import UserUnitDashboard from "./_components/user-unit-dashboard";

export const metadata = {
    title: "Executive Dashboard | SI-Mantap",
};

export const revalidate = 0; // Fresh real-time data for decision making

export default async function DashboardPage() {
    const { unitScope, role, userId } = await getServerUnitScope();

    // Separate user portal dashboard per unit (SIMRS vs IPSRS)
    if (role === "user" && userId) {
        const supabase = createAdminClient();
        const [{ data: profile }, { data: userTickets }] = await Promise.all([
            supabase.from("profiles").select("full_name, username").eq("id", userId).single(),
            supabase
                .from("tickets")
                .select(`
                    id,
                    title,
                    category,
                    priority,
                    status,
                    created_at,
                    location:locations(name),
                    assignee:profiles!tickets_assigned_to_fkey(full_name)
                `)
                .eq("unit_scope", unitScope)
                .or(`created_by.eq.${userId},requester_id.eq.${userId}`)
                .order("created_at", { ascending: false })
                .limit(30),
        ]);

        return (
            <UserUnitDashboard
                initialUnitScope={unitScope}
                userName={profile?.full_name || profile?.username || "Pengguna"}
                tickets={(userTickets as unknown as Parameters<typeof UserUnitDashboard>[0]["tickets"]) || []}
            />
        );
    }

    const data = await getDecisionDashboardData(unitScope);

    return (
        <div className="space-y-8 pb-10">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
                <div>
                    <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
                        Papan Kendali {UNIT_META[unitScope].shortLabel}
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        {UNIT_META[unitScope].label} — {UNIT_META[unitScope].description}
                    </p>
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                    {unitScope === "ipsrs" && (
                        <Link
                            href="/public/ipsrs-queue"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-semibold transition"
                        >
                            <Tv className="w-4 h-4" />
                            <span>Buka Layar TV Antrian</span>
                        </Link>
                    )}
                    <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 px-3 py-1.5 rounded-lg border">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Sinkronisasi Data Terkini</span>
                    </div>
                </div>
            </div>

            {/* SLA Legend Banner (Panduan Batas Waktu untuk Teknisi) */}
            <SlaLegendBanner />

            {/* 1. Action Center: Tiket Overdue, Stok Habis (0), & Approval */}
            <ActionCenter data={data.actionCenter} />

            {/* 2. Helpdesk Performance & Root Cause Analysis */}
            <HelpdeskInsights data={data.helpdesk} />

            {/* 3. Asset Lifecycle & Capex Replacement Planning */}
            <AssetLifecycle data={data.assets} />

            {/* 4. ATK & Consumables Reorder & Budget Forecast */}
            <ProcurementRecommendations data={data.procurement} />
        </div>
    );
}
