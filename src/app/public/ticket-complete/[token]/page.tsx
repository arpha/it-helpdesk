import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { getTicketCompletionContextByToken } from "@/lib/tickets/action-token";
import { TicketCompleteForm } from "./_components/ticket-complete-form";

export const metadata = {
    title: "Penyelesaian Tiket | SI-Mantap",
};

export const dynamic = "force-dynamic";

export default async function PublicTicketCompletePage({
    params,
}: {
    params: Promise<{ token: string }>;
}) {
    const { token } = await params;
    const context = await getTicketCompletionContextByToken(token);

    return (
        <div className="min-h-screen bg-[#F4F6F8] py-6 px-4">
            <div className="max-w-lg mx-auto space-y-4">
                <header className="text-center space-y-1 pb-1">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-bold tracking-wide">
                        SI-MANTAP
                    </div>
                    <h1 className="text-lg font-bold text-slate-900">
                        Penyelesaian Tugas Tiket
                    </h1>
                </header>

                {context.status === "valid" ? (
                    <TicketCompleteForm token={token} context={context} />
                ) : (
                    <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center shadow-xs space-y-3">
                        <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                            {context.status === "used" || context.status === "already_resolved" ? (
                                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                            ) : context.status === "expired" ? (
                                <Clock className="w-6 h-6 text-amber-600" />
                            ) : (
                                <AlertTriangle className="w-6 h-6 text-rose-600" />
                            )}
                        </div>
                        <h2 className="text-lg font-bold text-slate-900">
                            {context.status === "used" || context.status === "already_resolved"
                                ? "Link Sudah Digunakan"
                                : context.status === "expired"
                                  ? "Link Kedaluwarsa"
                                  : "Link Tidak Valid"}
                        </h2>
                        <p className="text-sm text-slate-600">
                            {context.status === "used" || context.status === "already_resolved"
                                ? "Tiket ini sudah diselesaikan sebelumnya. Tautan sekali pakai tidak dapat digunakan ulang."
                                : context.status === "expired"
                                  ? "Tautan ini telah melewati batas waktu 48 jam. Silakan balas #mangga ulang di WhatsApp atau selesaikan melalui aplikasi."
                                  : "Tautan tidak ditemukan atau sudah tidak berlaku."}
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
