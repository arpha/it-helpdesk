import { createAdminClient } from "@/lib/supabase/admin";
import { SLA_CONFIG } from "@/app/(dashboard)/dashboard/types";

export interface IpsrsQueueTicket {
    id: string;
    shortCode: string;
    title: string;
    category: string;
    categoryLabel: string;
    categoryColor: string;
    priority: "urgent" | "high" | "medium" | "low";
    status: "open" | "in_progress" | "resolved";
    locationName: string | null;
    technicianName: string | null;
    createdAt: string;
    resolvedAt: string | null;
    elapsedMinutes: number;
    slaHours: number;
    isOverdue: boolean;
}

export interface IpsrsQueuePayload {
    updatedAt: string;
    summary: {
        openCount: number;
        inProgressCount: number;
        resolvedTodayCount: number;
        urgentOpenCount: number;
    };
    queues: {
        incoming: IpsrsQueueTicket[];
        inProgress: IpsrsQueueTicket[];
        resolvedToday: IpsrsQueueTicket[];
    };
}

const PRIORITY_WEIGHT: Record<string, number> = {
    urgent: 0,
    high: 1,
    medium: 2,
    low: 3,
};

type RawTicketRow = {
    id: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    created_at: string;
    resolved_at: string | null;
    location: { name: string } | { name: string }[] | null;
    assignee: { full_name: string } | { full_name: string }[] | null;
};

function extractRelationName(
    rel: { name?: string; full_name?: string } | { name?: string; full_name?: string }[] | null,
    key: "name" | "full_name"
): string | null {
    if (!rel) return null;
    if (Array.isArray(rel)) return rel[0]?.[key] ?? null;
    return rel[key] ?? null;
}

function mapTicketRow(
    row: RawTicketRow,
    categoryMap: Map<string, { name: string; color: string }>,
    nowMs: number
): IpsrsQueueTicket {
    const priority = (["urgent", "high", "medium", "low"].includes(row.priority)
        ? row.priority
        : "medium") as IpsrsQueueTicket["priority"];
    const slaHours = SLA_CONFIG[priority]?.hours ?? 24;
    const createdMs = new Date(row.created_at).getTime();
    const endMs = row.resolved_at ? new Date(row.resolved_at).getTime() : nowMs;
    const elapsedMinutes = Math.max(0, Math.floor((endMs - createdMs) / 60000));
    const isOverdue = row.status !== "resolved" && elapsedMinutes > slaHours * 60;
    const cat = categoryMap.get(row.category);

    return {
        id: row.id,
        shortCode: row.id.slice(0, 6).toUpperCase(),
        title: row.title,
        category: row.category,
        categoryLabel: cat?.name || row.category,
        categoryColor: cat?.color || "slate",
        priority,
        status: row.status as IpsrsQueueTicket["status"],
        locationName: extractRelationName(row.location, "name"),
        technicianName: extractRelationName(row.assignee, "full_name"),
        createdAt: row.created_at,
        resolvedAt: row.resolved_at,
        elapsedMinutes,
        slaHours,
        isOverdue,
    };
}

/**
 * Fetches public-safe IPSRS ticket queue data for the TV display.
 */
export async function getIpsrsQueueData(): Promise<IpsrsQueuePayload> {
    const supabase = createAdminClient();
    const now = new Date();
    const nowMs = now.getTime();
    // Reset exactly at 00:00 WIB (Asia/Jakarta, UTC+7) regardless of server UTC timezone
    const jakartaDateStr = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(now);
    const startOfToday = new Date(`${jakartaDateStr}T00:00:00+07:00`);

    const selectFields = `
        id,
        title,
        category,
        priority,
        status,
        created_at,
        resolved_at,
        location:locations(name),
        assignee:profiles!tickets_assigned_to_fkey(full_name)
    `;

    const [{ data: categories }, { data: activeRows }, { data: resolvedRows }] = await Promise.all([
        supabase
            .from("ticket_categories")
            .select("slug, name, color")
            .eq("unit_scope", "ipsrs")
            .eq("is_active", true),
        supabase
            .from("tickets")
            .select(selectFields)
            .eq("unit_scope", "ipsrs")
            .in("status", ["open", "in_progress"])
            .order("created_at", { ascending: true })
            .limit(60),
        supabase
            .from("tickets")
            .select(selectFields)
            .eq("unit_scope", "ipsrs")
            .eq("status", "resolved")
            .gte("resolved_at", startOfToday.toISOString())
            .order("resolved_at", { ascending: false })
            .limit(20),
    ]);

    const categoryMap = new Map<string, { name: string; color: string }>();
    for (const c of categories || []) {
        categoryMap.set(c.slug, { name: c.name, color: c.color });
    }

    const mappedActive = ((activeRows || []) as unknown as RawTicketRow[]).map((r) =>
        mapTicketRow(r, categoryMap, nowMs)
    );

    const sortByPriorityThenAge = (a: IpsrsQueueTicket, b: IpsrsQueueTicket) => {
        const diff = (PRIORITY_WEIGHT[a.priority] ?? 9) - (PRIORITY_WEIGHT[b.priority] ?? 9);
        if (diff !== 0) return diff;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    };

    const incoming = mappedActive.filter((t) => t.status === "open").sort(sortByPriorityThenAge);
    const inProgress = mappedActive.filter((t) => t.status === "in_progress").sort(sortByPriorityThenAge);
    const resolvedToday = ((resolvedRows || []) as unknown as RawTicketRow[]).map((r) =>
        mapTicketRow(r, categoryMap, nowMs)
    );

    return {
        updatedAt: now.toISOString(),
        summary: {
            openCount: incoming.length,
            inProgressCount: inProgress.length,
            resolvedTodayCount: resolvedToday.length,
            urgentOpenCount: incoming.filter((t) => t.priority === "urgent").length,
        },
        queues: {
            incoming,
            inProgress,
            resolvedToday,
        },
    };
}
