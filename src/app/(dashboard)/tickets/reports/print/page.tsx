import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getComprehensiveTicketReport } from "../actions";
import ExecutiveReportPrint from "./_components/executive-report-print";

export const dynamic = "force-dynamic";

export const metadata = {
    title: "Laporan Eksekutif Tiket IT (PDF) | SI-Mantap",
};

type PageProps = {
    searchParams: Promise<{
        startDate?: string;
        endDate?: string;
        category?: string;
        status?: string;
        priority?: string;
        technicianId?: string;
        locationId?: string;
    }>;
};

function getDefaultMonthRange() {
    const now = new Date();
    const toWib = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    return {
        startDate: toWib(new Date(now.getFullYear(), now.getMonth(), 1)),
        endDate: toWib(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    };
}

export default async function TicketExecutiveReportPrintPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const defaults = getDefaultMonthRange();

    const filters = {
        startDate: params.startDate || defaults.startDate,
        endDate: params.endDate || defaults.endDate,
        category: params.category || "all",
        status: params.status || "all",
        priority: params.priority || "all",
        technicianId: params.technicianId || "all",
        locationId: params.locationId || "all",
    };

    const report = await getComprehensiveTicketReport(filters);

    const authClient = await createClient();
    const {
        data: { user },
    } = await authClient.auth.getUser();

    let preparedBy = "Admin IT Helpdesk";
    if (user) {
        const adminSupabase = createAdminClient();
        const { data: profile } = await adminSupabase
            .from("profiles")
            .select("full_name, username")
            .eq("id", user.id)
            .single();
        preparedBy = profile?.full_name || profile?.username || preparedBy;
    }

    return <ExecutiveReportPrint report={report} preparedBy={preparedBy} />;
}
