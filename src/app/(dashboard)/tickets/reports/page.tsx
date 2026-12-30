import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import TicketReportsClient from "./_components/ticket-reports-client";

export const metadata = {
    title: "Laporan Tiket IT Helpdesk | SI-Mantap",
};

export default function TicketReportsPage() {
    return (
        <Suspense
            fallback={
                <div className="flex items-center justify-center h-64">
                    <Loader2 className="h-8 w-8 animate-spin" />
                </div>
            }
        >
            <TicketReportsClient />
        </Suspense>
    );
}
