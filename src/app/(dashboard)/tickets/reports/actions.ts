"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { getTechnicianRolesForUnit, UnitScope } from "@/lib/unit-scope";

export type TicketReportFilters = {
    startDate: string; // YYYY-MM-DD
    endDate: string;   // YYYY-MM-DD
    category?: string; // "all" | "hardware" | "software" | "network" | "data"
    status?: string;   // "all" | "open" | "in_progress" | "resolved" | "closed" | "draft"
    priority?: string; // "all" | "low" | "medium" | "high" | "urgent"
    technicianId?: string;
    locationId?: string;
};

export type TicketReportItem = {
    id: string;
    short_code: string;
    title: string;
    description: string | null;
    category: string;
    priority: "low" | "medium" | "high" | "urgent";
    status: "draft" | "open" | "in_progress" | "resolved" | "closed";
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
    resolution_notes: string | null;
    requester_name: string;
    creator_name: string;
    assignee_id: string | null;
    assignee_name: string;
    resolver_name: string;
    location_id: string | null;
    location_name: string;
    asset_id: string | null;
    asset_code: string | null;
    asset_name: string | null;
    resolution_hours: number | null;
    sla_target_hours: number;
    sla_status: "on_time" | "breached" | "in_progress";
    parts_summary: string;
    parts_count: number;
    parts_cost: number;
    parts: Array<{
        item_id: string;
        name: string;
        unit: string;
        quantity: number;
        price: number;
        subtotal: number;
    }>;
};

export type CategoryBreakdown = {
    category: string;
    label: string;
    total: number;
    open: number;
    in_progress: number;
    resolved: number;
    closed: number;
    completion_rate: number;
    avg_resolution_hours: number | null;
    sla_compliant: number;
    sla_checked: number;
    sla_compliance_rate: number | null;
    parts_cost: number;
};

export type TechnicianPerformance = {
    id: string;
    name: string;
    total_assigned: number;
    completed: number;
    active: number;
    avg_resolution_hours: number | null;
    sla_compliant: number;
    sla_checked: number;
    sla_compliance_rate: number | null;
};

export type LocationBreakdown = {
    location_id: string;
    location_name: string;
    total: number;
    completed: number;
    active: number;
};

export type AssetBreakdown = {
    asset_id: string;
    asset_code: string;
    asset_name: string;
    location_name: string;
    total_tickets: number;
    open_tickets: number;
    parts_cost: number;
};

export type PartUsageSummary = {
    item_id: string;
    name: string;
    unit: string;
    total_quantity: number;
    unit_price: number;
    total_cost: number;
    ticket_count: number;
};

export type DailyTrendPoint = {
    date: string;
    label: string;
    created: number;
    resolved: number;
};

export type ComprehensiveTicketReport = {
    unit_scope: UnitScope;
    filters: TicketReportFilters;
    summary: {
        total_tickets: number;
        open_count: number;
        in_progress_count: number;
        resolved_count: number;
        closed_count: number;
        draft_count: number;
        completed_count: number;
        active_count: number;
        completion_rate: number;
        avg_resolution_hours: number | null;
        sla_target_checked: number;
        sla_on_time: number;
        sla_breached: number;
        sla_compliance_rate: number | null;
        total_parts_quantity: number;
        total_parts_cost: number;
    };
    by_category: CategoryBreakdown[];
    by_priority: Array<{ priority: string; label: string; count: number; target_hours: number; sla_on_time: number; sla_checked: number }>;
    by_status: Array<{ status: string; label: string; count: number }>;
    by_technician: TechnicianPerformance[];
    by_location: LocationBreakdown[];
    by_asset: AssetBreakdown[];
    parts_usage: PartUsageSummary[];
    daily_trend: DailyTrendPoint[];
    tickets: TicketReportItem[];
};

const SLA_TARGET_HOURS: Record<string, number> = {
    urgent: 4,
    high: 8,
    medium: 24,
    low: 48,
};

const CATEGORY_LABELS: Record<string, string> = {
    hardware: "Hardware",
    software: "Software",
    network: "Network / Jaringan",
    data: "Data & Database",
};

const PRIORITY_LABELS: Record<string, string> = {
    urgent: "Urgent (≤ 4 Jam)",
    high: "Tinggi (≤ 8 Jam)",
    medium: "Sedang (≤ 24 Jam)",
    low: "Rendah (≤ 48 Jam)",
};

const STATUS_LABELS: Record<string, string> = {
    draft: "Draf",
    open: "Menunggu",
    in_progress: "Diproses",
    resolved: "Selesai",
    closed: "Ditutup",
};

type RawTicketRow = {
    id: string;
    title: string;
    description: string | null;
    category: string;
    priority: "low" | "medium" | "high" | "urgent";
    status: "draft" | "open" | "in_progress" | "resolved" | "closed";
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
    resolution_notes: string | null;
    assigned_to: string | null;
    location_id: string | null;
    asset_id: string | null;
    creator: { full_name: string | null; username: string | null } | null;
    requester: { full_name: string | null; username: string | null } | null;
    assignee: { full_name: string | null; username: string | null } | null;
    resolver: { full_name: string | null; username: string | null } | null;
    location: { id: string; name: string } | null;
    asset: { id: string; name: string; asset_code: string } | null;
    parts: Array<{
        id: string;
        item_id: string;
        quantity: number;
        item: { id: string; name: string; unit: string | null; price: number | null } | null;
    }> | null;
};

export async function getTicketReportFilterOptions() {
    const supabase = createAdminClient();
    const { unitScope } = await getServerUnitScope();
    const techRoles = getTechnicianRolesForUnit(unitScope);
    const [{ data: technicians }, { data: locations }] = await Promise.all([
        supabase
            .from("profiles")
            .select("id, full_name, username, role")
            .in("role", techRoles)
            .neq("is_active", false)
            .order("full_name", { ascending: true }),
        supabase
            .from("locations")
            .select("id, name")
            .order("name", { ascending: true }),
    ]);

    return {
        technicians: (technicians || []).map((t) => ({
            id: t.id,
            name: t.full_name || t.username || "Teknisi",
        })),
        locations: locations || [],
    };
}

export async function getComprehensiveTicketReport(
    filters: TicketReportFilters
): Promise<ComprehensiveTicketReport> {
    const supabase = createAdminClient();
    const { unitScope } = await getServerUnitScope();

    const startIso = `${filters.startDate}T00:00:00+07:00`;
    const endIso = `${filters.endDate}T23:59:59.999+07:00`;

    const { data: dynamicCategories } = await supabase
        .from("ticket_categories")
        .select("slug, name")
        .eq("unit_scope", unitScope)
        .order("sort_order", { ascending: true });

    const selectClause = `
        id,
        title,
        description,
        category,
        priority,
        status,
        created_at,
        updated_at,
        resolved_at,
        resolution_notes,
        assigned_to,
        location_id,
        asset_id,
        creator:profiles!tickets_created_by_fkey(full_name, username),
        requester:profiles!tickets_requester_id_fkey(full_name, username),
        assignee:profiles!tickets_assigned_to_fkey(full_name, username),
        resolver:profiles!tickets_resolved_by_fkey(full_name, username),
        location:locations(id, name),
        asset:assets(id, name, asset_code),
        parts:ticket_parts(id, item_id, quantity, item:atk_items(id, name, unit, price))
    `;

    const allRows: RawTicketRow[] = [];
    const pageSize = 1000;
    let page = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from("tickets")
            .select(selectClause)
            .eq("unit_scope", unitScope)
            .gte("created_at", startIso)
            .lte("created_at", endIso)
            .order("created_at", { ascending: false })
            .range(page * pageSize, (page + 1) * pageSize - 1);

        if (filters.category && filters.category !== "all") {
            query = query.eq("category", filters.category);
        }
        if (filters.status && filters.status !== "all") {
            query = query.eq("status", filters.status);
        }
        if (filters.priority && filters.priority !== "all") {
            query = query.eq("priority", filters.priority);
        }
        if (filters.technicianId && filters.technicianId !== "all") {
            query = query.eq("assigned_to", filters.technicianId);
        }
        if (filters.locationId && filters.locationId !== "all") {
            query = query.eq("location_id", filters.locationId);
        }

        const { data, error } = await query;
        if (error) {
            throw new Error(error.message);
        }

        const batch = (data as unknown as RawTicketRow[]) || [];
        allRows.push(...batch);
        if (batch.length < pageSize) {
            hasMore = false;
        } else {
            page++;
        }
    }

    const nowMs = Date.now();
    const tickets: TicketReportItem[] = [];

    // Aggregation containers
    const categoryLabels: Record<string, string> = { ...CATEGORY_LABELS };
    const categoryOrder: string[] = [];
    for (const dc of dynamicCategories || []) {
        categoryLabels[dc.slug] = dc.name;
        if (!categoryOrder.includes(dc.slug)) {
            categoryOrder.push(dc.slug);
        }
    }
    if (categoryOrder.length === 0) {
        categoryOrder.push(...["hardware", "software", "network", "data"]);
    }
    for (const r of allRows) {
        if (r.category && !categoryOrder.includes(r.category)) {
            categoryOrder.push(r.category);
        }
    }

    const catMap = new Map<
        string,
        {
            total: number;
            open: number;
            in_progress: number;
            resolved: number;
            closed: number;
            durations: number[];
            sla_compliant: number;
            sla_checked: number;
            parts_cost: number;
        }
    >();
    for (const c of categoryOrder) {
        catMap.set(c, {
            total: 0,
            open: 0,
            in_progress: 0,
            resolved: 0,
            closed: 0,
            durations: [],
            sla_compliant: 0,
            sla_checked: 0,
            parts_cost: 0,
        });
    }

    const priorityOrder = ["urgent", "high", "medium", "low"];
    const prioMap = new Map<string, { count: number; sla_on_time: number; sla_checked: number }>();
    for (const p of priorityOrder) {
        prioMap.set(p, { count: 0, sla_on_time: 0, sla_checked: 0 });
    }

    const statusOrder = ["open", "in_progress", "resolved", "closed", "draft"];
    const statusMap = new Map<string, number>();
    for (const s of statusOrder) statusMap.set(s, 0);

    const techMap = new Map<
        string,
        {
            id: string;
            name: string;
            total_assigned: number;
            completed: number;
            active: number;
            durations: number[];
            sla_compliant: number;
            sla_checked: number;
        }
    >();

    const locMap = new Map<string, LocationBreakdown>();
    const assetMap = new Map<string, AssetBreakdown>();
    const partMap = new Map<string, PartUsageSummary>();
    const trendMap = new Map<string, { created: number; resolved: number }>();

    // Seed daily trend dates across range (max 180 days to keep chart readable)
    const startObj = new Date(`${filters.startDate}T00:00:00+07:00`);
    const endObj = new Date(`${filters.endDate}T00:00:00+07:00`);
    const diffDays = Math.round((endObj.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays <= 180) {
        for (let d = 0; d <= diffDays; d++) {
            const cur = new Date(startObj.getTime() + d * 86400000);
            const dateKey = cur.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
            trendMap.set(dateKey, { created: 0, resolved: 0 });
        }
    }

    const allDurations: number[] = [];
    let slaChecked = 0;
    let slaOnTime = 0;
    let slaBreached = 0;
    let totalPartsQty = 0;
    let totalPartsCost = 0;

    for (const row of allRows) {
        const createdMs = new Date(row.created_at).getTime();
        const completedTimestamp =
            row.resolved_at ||
            (row.status === "resolved" || row.status === "closed" ? row.updated_at : null);
        const isCompleted = row.status === "resolved" || row.status === "closed";

        const resolutionHours =
            isCompleted && completedTimestamp
                ? Math.max(0, (new Date(completedTimestamp).getTime() - createdMs) / 3600000)
                : null;

        const targetHours = SLA_TARGET_HOURS[row.priority] ?? 24;
        let slaStatus: "on_time" | "breached" | "in_progress" = "in_progress";
        if (resolutionHours !== null) {
            slaStatus = resolutionHours <= targetHours ? "on_time" : "breached";
            slaChecked++;
            if (slaStatus === "on_time") slaOnTime++;
            else slaBreached++;
            allDurations.push(resolutionHours);
        } else if (row.status === "open" || row.status === "in_progress") {
            const elapsedHours = (nowMs - createdMs) / 3600000;
            if (elapsedHours > targetHours) {
                slaStatus = "breached";
                slaChecked++;
                slaBreached++;
            }
        }

        const parts = (row.parts || []).map((p) => {
            const unitPrice = Number(p.item?.price || 0);
            const qty = Number(p.quantity || 0);
            return {
                item_id: p.item_id,
                name: p.item?.name || "Item",
                unit: p.item?.unit || "pcs",
                quantity: qty,
                price: unitPrice,
                subtotal: unitPrice * qty,
            };
        });

        const partsCount = parts.reduce((acc, p) => acc + p.quantity, 0);
        const partsCost = parts.reduce((acc, p) => acc + p.subtotal, 0);
        totalPartsQty += partsCount;
        totalPartsCost += partsCost;

        const partsSummary =
            parts.length > 0
                ? parts.map((p) => `${p.name} (${p.quantity} ${p.unit})`).join(", ")
                : "-";

        const creatorName = row.creator?.full_name || row.creator?.username || "-";
        const requesterName = row.requester?.full_name || row.requester?.username || creatorName;
        const assigneeName = row.assignee?.full_name || row.assignee?.username || "Belum ditugaskan";
        const resolverName = row.resolver?.full_name || row.resolver?.username || "-";
        const locationName = row.location?.name || "-";

        const reportItem: TicketReportItem = {
            id: row.id,
            short_code: row.id.slice(0, 8).toUpperCase(),
            title: row.title,
            description: row.description,
            category: row.category,
            priority: row.priority,
            status: row.status,
            created_at: row.created_at,
            updated_at: row.updated_at,
            resolved_at: completedTimestamp,
            resolution_notes: row.resolution_notes,
            requester_name: requesterName,
            creator_name: creatorName,
            assignee_id: row.assigned_to,
            assignee_name: assigneeName,
            resolver_name: resolverName,
            location_id: row.location_id,
            location_name: locationName,
            asset_id: row.asset_id,
            asset_code: row.asset?.asset_code || null,
            asset_name: row.asset?.name || null,
            resolution_hours: resolutionHours,
            sla_target_hours: targetHours,
            sla_status: slaStatus,
            parts_summary: partsSummary,
            parts_count: partsCount,
            parts_cost: partsCost,
            parts,
        };
        tickets.push(reportItem);

        // Category aggregation
        const catBucket = catMap.get(row.category) || {
            total: 0,
            open: 0,
            in_progress: 0,
            resolved: 0,
            closed: 0,
            durations: [],
            sla_compliant: 0,
            sla_checked: 0,
            parts_cost: 0,
        };
        catBucket.total++;
        if (row.status === "open") catBucket.open++;
        if (row.status === "in_progress") catBucket.in_progress++;
        if (row.status === "resolved") catBucket.resolved++;
        if (row.status === "closed") catBucket.closed++;
        if (resolutionHours !== null) catBucket.durations.push(resolutionHours);
        if (slaStatus !== "in_progress") {
            catBucket.sla_checked++;
            if (slaStatus === "on_time") catBucket.sla_compliant++;
        }
        catBucket.parts_cost += partsCost;
        catMap.set(row.category, catBucket);

        // Priority aggregation
        const prioBucket = prioMap.get(row.priority) || { count: 0, sla_on_time: 0, sla_checked: 0 };
        prioBucket.count++;
        if (slaStatus !== "in_progress") {
            prioBucket.sla_checked++;
            if (slaStatus === "on_time") prioBucket.sla_on_time++;
        }
        prioMap.set(row.priority, prioBucket);

        // Status aggregation
        statusMap.set(row.status, (statusMap.get(row.status) || 0) + 1);

        // Technician aggregation
        const techKey = row.assigned_to || "unassigned";
        const techBucket = techMap.get(techKey) || {
            id: techKey,
            name: assigneeName,
            total_assigned: 0,
            completed: 0,
            active: 0,
            durations: [],
            sla_compliant: 0,
            sla_checked: 0,
        };
        techBucket.total_assigned++;
        if (isCompleted) techBucket.completed++;
        else if (row.status !== "draft") techBucket.active++;
        if (resolutionHours !== null) techBucket.durations.push(resolutionHours);
        if (slaStatus !== "in_progress") {
            techBucket.sla_checked++;
            if (slaStatus === "on_time") techBucket.sla_compliant++;
        }
        techMap.set(techKey, techBucket);

        // Location aggregation
        const locKey = row.location_id || "unspecified";
        const locBucket = locMap.get(locKey) || {
            location_id: locKey,
            location_name: locationName === "-" ? "Lokasi Tidak Spesifik" : locationName,
            total: 0,
            completed: 0,
            active: 0,
        };
        locBucket.total++;
        if (isCompleted) locBucket.completed++;
        else if (row.status !== "draft") locBucket.active++;
        locMap.set(locKey, locBucket);

        // Asset aggregation
        if (row.asset_id && row.asset) {
            const existingAsset = assetMap.get(row.asset_id) || {
                asset_id: row.asset_id,
                asset_code: row.asset.asset_code,
                asset_name: row.asset.name,
                location_name: locationName,
                total_tickets: 0,
                open_tickets: 0,
                parts_cost: 0,
            };
            existingAsset.total_tickets++;
            if (!isCompleted && row.status !== "draft") existingAsset.open_tickets++;
            existingAsset.parts_cost += partsCost;
            assetMap.set(row.asset_id, existingAsset);
        }

        // Parts aggregation
        for (const p of parts) {
            const existingPart = partMap.get(p.item_id) || {
                item_id: p.item_id,
                name: p.name,
                unit: p.unit,
                total_quantity: 0,
                unit_price: p.price,
                total_cost: 0,
                ticket_count: 0,
            };
            existingPart.total_quantity += p.quantity;
            existingPart.total_cost += p.subtotal;
            existingPart.ticket_count += 1;
            partMap.set(p.item_id, existingPart);
        }

        // Daily trend
        const createdDay = new Date(row.created_at).toLocaleDateString("en-CA", {
            timeZone: "Asia/Jakarta",
        });
        const createdPoint = trendMap.get(createdDay) || { created: 0, resolved: 0 };
        createdPoint.created++;
        trendMap.set(createdDay, createdPoint);

        if (isCompleted && completedTimestamp) {
            const resolvedDay = new Date(completedTimestamp).toLocaleDateString("en-CA", {
                timeZone: "Asia/Jakarta",
            });
            if (trendMap.has(resolvedDay)) {
                const resolvedPoint = trendMap.get(resolvedDay)!;
                resolvedPoint.resolved++;
            }
        }
    }

    const totalTickets = tickets.length;
    const openCount = statusMap.get("open") || 0;
    const inProgressCount = statusMap.get("in_progress") || 0;
    const resolvedCount = statusMap.get("resolved") || 0;
    const closedCount = statusMap.get("closed") || 0;
    const draftCount = statusMap.get("draft") || 0;
    const completedCount = resolvedCount + closedCount;
    const activeCount = openCount + inProgressCount;

    const avg = (arr: number[]) =>
        arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

    const by_category: CategoryBreakdown[] = categoryOrder.map((cat) => {
        const b = catMap.get(cat)!;
        const done = b.resolved + b.closed;
        return {
            category: cat,
            label: categoryLabels[cat] || cat,
            total: b.total,
            open: b.open,
            in_progress: b.in_progress,
            resolved: b.resolved,
            closed: b.closed,
            completion_rate: b.total > 0 ? Math.round((done / b.total) * 100) : 0,
            avg_resolution_hours: avg(b.durations),
            sla_compliant: b.sla_compliant,
            sla_checked: b.sla_checked,
            sla_compliance_rate:
                b.sla_checked > 0 ? Math.round((b.sla_compliant / b.sla_checked) * 100) : null,
            parts_cost: b.parts_cost,
        };
    });

    const by_priority = priorityOrder.map((p) => {
        const b = prioMap.get(p)!;
        return {
            priority: p,
            label: PRIORITY_LABELS[p] || p,
            count: b.count,
            target_hours: SLA_TARGET_HOURS[p] ?? 24,
            sla_on_time: b.sla_on_time,
            sla_checked: b.sla_checked,
        };
    });

    const by_status = statusOrder.map((s) => ({
        status: s,
        label: STATUS_LABELS[s] || s,
        count: statusMap.get(s) || 0,
    }));

    const by_technician: TechnicianPerformance[] = Array.from(techMap.values())
        .map((t) => ({
            id: t.id,
            name: t.name,
            total_assigned: t.total_assigned,
            completed: t.completed,
            active: t.active,
            avg_resolution_hours: avg(t.durations),
            sla_compliant: t.sla_compliant,
            sla_checked: t.sla_checked,
            sla_compliance_rate:
                t.sla_checked > 0 ? Math.round((t.sla_compliant / t.sla_checked) * 100) : null,
        }))
        .sort((a, b) => b.total_assigned - a.total_assigned);

    const by_location = Array.from(locMap.values()).sort((a, b) => b.total - a.total);
    const by_asset = Array.from(assetMap.values()).sort((a, b) => b.total_tickets - a.total_tickets);
    const parts_usage = Array.from(partMap.values()).sort((a, b) => b.total_cost - a.total_cost || b.total_quantity - a.total_quantity);

    const daily_trend: DailyTrendPoint[] = Array.from(trendMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, val]) => ({
            date,
            label: new Date(`${date}T00:00:00+07:00`).toLocaleDateString("id-ID", {
                day: "2-digit",
                month: "short",
            }),
            created: val.created,
            resolved: val.resolved,
        }));

    return {
        unit_scope: unitScope,
        filters,
        summary: {
            total_tickets: totalTickets,
            open_count: openCount,
            in_progress_count: inProgressCount,
            resolved_count: resolvedCount,
            closed_count: closedCount,
            draft_count: draftCount,
            completed_count: completedCount,
            active_count: activeCount,
            completion_rate: totalTickets > 0 ? Math.round((completedCount / totalTickets) * 100) : 0,
            avg_resolution_hours: avg(allDurations),
            sla_target_checked: slaChecked,
            sla_on_time: slaOnTime,
            sla_breached: slaBreached,
            sla_compliance_rate: slaChecked > 0 ? Math.round((slaOnTime / slaChecked) * 100) : null,
            total_parts_quantity: totalPartsQty,
            total_parts_cost: totalPartsCost,
        },
        by_category,
        by_priority,
        by_status,
        by_technician,
        by_location,
        by_asset,
        parts_usage,
        daily_trend,
        tickets,
    };
}
