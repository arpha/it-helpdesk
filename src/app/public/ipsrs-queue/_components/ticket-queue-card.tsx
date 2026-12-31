"use client";

import { Clock, MapPin, UserCheck, AlertTriangle, CheckCircle2 } from "lucide-react";
import type { IpsrsQueueTicket } from "@/lib/ipsrs-queue";

const PRIORITY_STYLES: Record<
    IpsrsQueueTicket["priority"],
    { label: string; badge: string; border: string }
> = {
    urgent: {
        label: "URGENT",
        badge: "bg-red-500 text-white border-red-400 animate-pulse",
        border: "border-l-red-500",
    },
    high: {
        label: "HIGH",
        badge: "bg-orange-500/20 text-orange-300 border-orange-500/40",
        border: "border-l-orange-500",
    },
    medium: {
        label: "MEDIUM",
        badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
        border: "border-l-amber-400",
    },
    low: {
        label: "LOW",
        badge: "bg-sky-500/20 text-sky-300 border-sky-500/40",
        border: "border-l-sky-400",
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
    const pStyle = PRIORITY_STYLES[ticket.priority];

    return (
        <div
            className={`rounded-xl border border-slate-800 border-l-4 ${pStyle.border} bg-slate-900/90 p-4 shadow-md transition-all duration-500 ${
                isHighlighted
                    ? "ring-2 ring-cyan-400 bg-slate-800/95 scale-[1.01]"
                    : ""
            }`}
        >
            {/* Top row: Code + Priority + Category */}
            <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-sm font-bold tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                        #{ticket.shortCode}
                    </span>
                    <span
                        className={`text-xs font-bold px-2 py-0.5 rounded border ${pStyle.badge}`}
                    >
                        {pStyle.label}
                    </span>
                </div>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 truncate max-w-[160px]">
                    {ticket.categoryLabel}
                </span>
            </div>

            {/* Title */}
            <h3 className="text-lg font-bold text-white leading-snug line-clamp-2 mb-2.5">
                {ticket.title}
            </h3>

            {/* Meta row: Location & Technician */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-300">
                <div className="flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="truncate font-medium">
                        {ticket.locationName || "Lokasi Umum"}
                    </span>
                </div>

                {ticket.technicianName && (
                    <div className="flex items-center gap-1.5 text-emerald-300 min-w-0">
                        <UserCheck className="w-4 h-4 shrink-0" />
                        <span className="truncate font-medium">{ticket.technicianName}</span>
                    </div>
                )}
            </div>

            {/* Bottom row: Time & SLA */}
            <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                {ticket.status === "resolved" ? (
                    <>
                        <span className="flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Selesai pukul {formatTime(ticket.resolvedAt)} WIB
                        </span>
                        <span>Durasi: {formatDuration(ticket.elapsedMinutes)}</span>
                    </>
                ) : (
                    <>
                        <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Masuk {formatTime(ticket.createdAt)} WIB
                        </span>
                        {ticket.isOverdue ? (
                            <span className="flex items-center gap-1 text-red-400 font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Lewat SLA ({formatDuration(ticket.elapsedMinutes)})
                            </span>
                        ) : (
                            <span>Berjalan {formatDuration(ticket.elapsedMinutes)}</span>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
