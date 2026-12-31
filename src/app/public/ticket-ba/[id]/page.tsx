import { AlertTriangle } from "lucide-react";
import { getTicketBaDetails } from "@/lib/tickets/ba-helper";
import { TicketBaView } from "@/components/tickets/ticket-ba-view";

export const metadata = {
    title: "Berita Acara Penyelesaian Tiket | SI-Mantap",
};

export const dynamic = "force-dynamic";

export default async function PublicTicketBaPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ sign?: string }>;
}) {
    const { id } = await params;
    const { sign } = await searchParams;
    const ba = await getTicketBaDetails(id, sign);

    if (!ba) {
        return (
            <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center p-4">
                <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2">
                    <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
                    <h1 className="text-lg font-bold text-slate-900">Berita Acara Tidak Ditemukan</h1>
                    <p className="text-sm text-slate-500">
                        Data tiket tidak ditemukan atau telah dihapus.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#F4F6F8] py-4 print:bg-white print:py-0">
            <TicketBaView initialBa={ba} signToken={ba.canSignWithToken ? sign : undefined} />
        </div>
    );
}
