"use client";

import { MapPin, User, Clock, CheckCircle2, AlertCircle } from "lucide-react";
import type { IpsrsQueueTicket } from "@/lib/ipsrs-queue";

const PRIORITY_META: Record<
    IpsrsQueueTicket["priority"],
    { label: string; dot: string; text: string; bg: string }
> = {
    urgent: {
        label: "Urgent",
        dot: "bg-rose-600",
        text: "text-rose-700",
        bg: "bg-rose-50 border-rose-200/80",
    },
    high: {
        label: "High",
        dot: "bg-orange-500",
        text: "text-orange-700",
        bg: "bg-orange-50 border-orange-200/80",
    },
    medium: {
        label: "Medium",
        dot: "bg-amber-500",
        text: "text-amber-700",
        bg: "bg-amber-50/70 border-amber-200/70",
    },
    low: {
        label: "Low",
        dot: "bg-slate-400",
        text: "text-slate-600",
        bg: "bg-slate-100 border-slate-200/80",
    },
};

function formatDuration(minutes: number): string {
    if (minutes < 60) return `${minutes} mnt`;
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem > 0 ? `${hours}j ${rem}m` : `${hours} jam`;
}

function formatTime(iso: string | null): string {
    if (!iso) return "-";
    return new Date(iso).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
    });
}

interface TicketQueueCardProps {
    ticket: IpsrsQueueTicket;
    isHighlighted?: boolean;
}

export function TicketQueueCard({ ticket, isHighlighted }: TicketQueueCardProps) {
    const pMeta = PRIORITY_META[ticket.priority];
    const cleanTitle = ticket.title.replace(/^\[WA\]\s*/i, "").trim();

    return (
        <article
            className={`rounded-xl border bg-white p-4 transition-all duration-500 ${
                isHighlighted
                    ? "border-blue-500 ring-4 ring-blue-500/10 shadow-md"
                    : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            }`}
        >
            {/* Top Meta Row */}
            <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold tracking-wide text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                        #{ticket.shortCode}
                    </span>
                    <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-md border ${pMeta.bg} ${pMeta.text}`}
                    >
                        <span className={`w-1.5 h-1.5 rounded-full ${pMeta.dot}`} />
                        {pMeta.label}
                    </span>
                </div>
                <span className="text-xs font-medium text-slate-500 truncate max-w-[160px]">
                    {ticket.categoryLabel}
                </span>
            </div>

            {/* Location + Title */}
            <div className="mb-3">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 mb-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{ticket.locationName || "Lokasi Umum"}</span>
                </div>
                <h3 className="text-[15px] font-medium text-slate-600 leading-snug line-clamp-2">
                    {cleanTitle}
                </h3>
            </div>

            {/* Footer Row */}
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                {ticket.status === "resolved" ? (
                    <>
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Selesai {formatTime(ticket.resolvedAt)}
                        </span>
                        <div className="flex items-center gap-3 text-slate-500">
                            {ticket.technicianName && (
                                <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
                                    <User className="w-3 h-3 text-slate-400" />
                                    {ticket.technicianName}
                                </span>
                            )}
                            <span className="tabular-nums">{formatDuration(ticket.elapsedMinutes)}</span>
                        </div>
                    </>
                ) : (
                    <>
                        {ticket.technicianName ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium truncate max-w-[180px]">
                                <User className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                <span className="truncate">{ticket.technicianName}</span>
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-slate-400">
                                <Clock className="w-3.5 h-3.5" />
                                Masuk {formatTime(ticket.createdAt)}
                            </span>
                        )}

                        {ticket.isOverdue ? (
                            <span className="inline-flex items-center gap-1 text-rose-600 font-semibold tabular-nums shrink-0">
                                <AlertCircle className="w-3.5 h-3.5" />
                                +{formatDuration(ticket.elapsedMinutes)}
                            </span>
                        ) : (
                            <span className="text-slate-400 tabular-nums shrink-0">
                                {formatDuration(ticket.elapsedMinutes)}
                            </span>
                        )}
                    </>
                )}
            </div>
        </article>
    );
}
