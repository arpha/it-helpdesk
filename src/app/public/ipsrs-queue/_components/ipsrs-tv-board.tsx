"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Volume2,
    VolumeX,
    Maximize2,
    Minimize2,
    Inbox,
    Clock,
    CheckCircle2,
    Radio,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { IpsrsQueuePayload, IpsrsQueueTicket } from "@/lib/ipsrs-queue";
import { TicketQueueCard } from "./ticket-queue-card";
import { useTvAnnouncer } from "./use-tv-announcer";

const POLL_INTERVAL_MS = 8000;
const ROLL_SPEED_DOWN_PX_PER_SEC = 28;
const ROLL_SPEED_UP_PX_PER_SEC = 180;
const PAUSE_AT_EDGE_MS = 2200;

interface QueueColumnProps {
    title: string;
    subtitle: string;
    count: number;
    tickets: IpsrsQueueTicket[];
    dotColor: string;
    countStyle: string;
    emptyIcon: React.ReactNode;
    highlightedIds: Set<string>;
    emptyMessage: string;
}

function QueueColumn({
    title,
    subtitle,
    count,
    tickets,
    dotColor,
    countStyle,
    emptyIcon,
    highlightedIds,
    emptyMessage,
}: QueueColumnProps) {
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [isPaused, setIsPaused] = useState(false);
    const [isOverflowing, setIsOverflowing] = useState(false);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;

        const checkOverflow = () => {
            setIsOverflowing(el.scrollHeight > el.clientHeight + 4);
        };

        checkOverflow();
        const resizeObs = new ResizeObserver(checkOverflow);
        resizeObs.observe(el);

        let rafId = 0;
        let lastTime = performance.now();
        let phase: "pause_top" | "down" | "pause_bottom" | "up" = "pause_top";
        let pauseElapsed = 0;
        let virtualTop = el.scrollTop;

        const tick = (now: number) => {
            const dtMs = Math.min(now - lastTime, 100);
            lastTime = now;

            const maxScroll = el.scrollHeight - el.clientHeight;
            if (maxScroll <= 4 || isPaused) {
                virtualTop = el.scrollTop;
                rafId = requestAnimationFrame(tick);
                return;
            }

            if (phase === "pause_top") {
                pauseElapsed += dtMs;
                if (pauseElapsed >= PAUSE_AT_EDGE_MS) {
                    pauseElapsed = 0;
                    phase = "down";
                }
            } else if (phase === "down") {
                virtualTop += (ROLL_SPEED_DOWN_PX_PER_SEC * dtMs) / 1000;
                if (virtualTop >= maxScroll) {
                    virtualTop = maxScroll;
                    el.scrollTop = maxScroll;
                    phase = "pause_bottom";
                    pauseElapsed = 0;
                } else {
                    el.scrollTop = virtualTop;
                }
            } else if (phase === "pause_bottom") {
                pauseElapsed += dtMs;
                if (pauseElapsed >= PAUSE_AT_EDGE_MS) {
                    pauseElapsed = 0;
                    phase = "up";
                }
            } else if (phase === "up") {
                virtualTop -= (ROLL_SPEED_UP_PX_PER_SEC * dtMs) / 1000;
                if (virtualTop <= 0) {
                    virtualTop = 0;
                    el.scrollTop = 0;
                    phase = "pause_top";
                    pauseElapsed = 0;
                } else {
                    el.scrollTop = virtualTop;
                }
            }

            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(rafId);
            resizeObs.disconnect();
        };
    }, [tickets.length, isPaused]);

    return (
        <section
            className="flex flex-col rounded-2xl bg-slate-100/70 border border-slate-200/80 overflow-hidden min-h-0"
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            onTouchStart={() => setIsPaused(true)}
            onTouchEnd={() => setIsPaused(false)}
        >
            {/* Column Header */}
            <div className="px-5 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
                        <h2 className="text-lg font-bold tracking-tight text-slate-900 truncate">
                            {title}
                        </h2>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 pl-5 truncate">{subtitle}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {isOverflowing && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-500">
                            {isPaused ? "Jeda" : "Auto-roll"}
                        </span>
                    )}
                    <span
                        className={`text-xl font-bold px-3 py-1 rounded-xl tabular-nums ${countStyle}`}
                    >
                        {count}
                    </span>
                </div>
            </div>

            {/* Scrollable Ticket List */}
            <div
                ref={scrollRef}
                className="flex-1 p-3.5 space-y-2.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {tickets.length === 0 ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
                        <div className="w-11 h-11 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 mb-3 shadow-xs">
                            {emptyIcon}
                        </div>
                        <p className="text-sm font-medium text-slate-500">{emptyMessage}</p>
                    </div>
                ) : (
                    tickets.map((ticket) => (
                        <TicketQueueCard
                            key={ticket.id}
                            ticket={ticket}
                            isHighlighted={highlightedIds.has(ticket.id)}
                        />
                    ))
                )}
            </div>
        </section>
    );
}

function buildStatusMap(payload: IpsrsQueuePayload): Map<string, string> {
    const map = new Map<string, string>();
    for (const t of payload.queues.incoming) map.set(t.id, "open");
    for (const t of payload.queues.inProgress) map.set(t.id, "in_progress");
    for (const t of payload.queues.resolvedToday) map.set(t.id, "resolved");
    return map;
}

export function IpsrsTvBoard({ initialData }: { initialData: IpsrsQueuePayload }) {
    const [data, setData] = useState<IpsrsQueuePayload>(initialData);
    const [now, setNow] = useState<Date>(() => new Date());
    const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());

    const prevStatusMapRef = useRef<Map<string, string>>(buildStatusMap(initialData));
    const isFetchingRef = useRef(false);
    const { soundEnabled, toggleSound, isSpeaking, currentText, enqueueAnnouncement } =
        useTvAnnouncer();

    const highlightTicket = useCallback((id: string) => {
        setHighlightedIds((prev) => new Set(prev).add(id));
        setTimeout(() => {
            setHighlightedIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }, 6500);
    }, []);

    const detectChangesAndAnnounce = useCallback(
        (nextData: IpsrsQueuePayload) => {
            const prevMap = prevStatusMapRef.current;

            for (const t of nextData.queues.incoming) {
                const prevStatus = prevMap.get(t.id);
                if (!prevStatus) {
                    highlightTicket(t.id);
                    const prefix =
                        t.priority === "urgent" ? "Perhatian, tiket prioritas darurat. " : "";
                    const loc = t.locationName ? `di ${t.locationName}` : "";
                    enqueueAnnouncement(
                        `open-${t.id}`,
                        `${prefix}Tiket baru masuk untuk IPSRS, kode ${t.shortCode}, ${loc}. Keluhan: ${t.title}.`
                    );
                }
            }

            for (const t of nextData.queues.inProgress) {
                const prevStatus = prevMap.get(t.id);
                if (prevStatus !== "in_progress") {
                    highlightTicket(t.id);
                    const loc = t.locationName ? `di ${t.locationName}` : "";
                    const tech = t.technicianName || "teknisi IPSRS";
                    enqueueAnnouncement(
                        `proc-${t.id}`,
                        `Perhatian, tiket kode ${t.shortCode} ${loc}, keluhan ${t.title}, sekarang sedang diproses oleh ${tech}.`
                    );
                }
            }

            for (const t of nextData.queues.resolvedToday) {
                const prevStatus = prevMap.get(t.id);
                if (prevStatus && prevStatus !== "resolved") {
                    highlightTicket(t.id);
                    const loc = t.locationName ? `di ${t.locationName}` : "";
                    const tech = t.technicianName ? ` oleh ${t.technicianName}` : "";
                    enqueueAnnouncement(
                        `res-${t.id}`,
                        `Tiket kode ${t.shortCode} ${loc}, keluhan ${t.title}, telah selesai ditangani${tech}.`
                    );
                }
            }

            prevStatusMapRef.current = buildStatusMap(nextData);
        },
        [enqueueAnnouncement, highlightTicket]
    );

    const fetchLatest = useCallback(async () => {
        if (isFetchingRef.current) return;
        isFetchingRef.current = true;
        try {
            const res = await fetch("/api/public/ipsrs-queue", { cache: "no-store" });
            if (!res.ok) return;
            const nextData = (await res.json()) as IpsrsQueuePayload;
            detectChangesAndAnnounce(nextData);
            setData(nextData);
        } catch (err) {
            console.error("Failed to refresh IPSRS queue:", err);
        } finally {
            isFetchingRef.current = false;
        }
    }, [detectChangesAndAnnounce]);

    // Real-time clock (every 1s)
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    // Polling fallback (every 8s)
    useEffect(() => {
        const timer = setInterval(() => {
            void fetchLatest();
        }, POLL_INTERVAL_MS);
        return () => clearInterval(timer);
    }, [fetchLatest]);

    // Supabase Realtime subscription for unit_scope = 'ipsrs'
    useEffect(() => {
        const supabase = createClient();
        const channel = supabase
            .channel("ipsrs-tv-queue")
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "tickets",
                    filter: "unit_scope=eq.ipsrs",
                },
                () => {
                    void fetchLatest();
                }
            )
            .subscribe((status) => {
                setIsRealtimeConnected(status === "SUBSCRIBED");
            });

        return () => {
            void supabase.removeChannel(channel);
        };
    }, [fetchLatest]);

    // Fullscreen listener
    useEffect(() => {
        const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener("fullscreenchange", onFsChange);
        return () => document.removeEventListener("fullscreenchange", onFsChange);
    }, []);

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else {
            document.exitFullscreen().catch(() => {});
        }
    };

    const formattedTime = useMemo(
        () =>
            now.toLocaleTimeString("id-ID", {
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Jakarta",
            }),
        [now]
    );

    const formattedSeconds = useMemo(
        () =>
            now.toLocaleTimeString("id-ID", {
                second: "2-digit",
                timeZone: "Asia/Jakarta",
            }).padStart(2, "0"),
        [now]
    );

    const formattedDate = useMemo(
        () =>
            now.toLocaleDateString("id-ID", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "Asia/Jakarta",
            }),
        [now]
    );

    return (
        <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#F4F6F8] text-slate-900 flex flex-col p-4 lg:p-6 gap-4 select-none">
            {/* Clean Top Bar */}
            <header className="rounded-2xl bg-white border border-slate-200/90 px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-4">
                    <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm tracking-tight shrink-0">
                        IPSRS
                    </div>
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-slate-900">
                                Antrian Layanan Sarana & Prasarana
                            </h1>
                            {data.summary.urgentOpenCount > 0 && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping" />
                                    {data.summary.urgentOpenCount} Urgent
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                            <span className="inline-flex items-center gap-1.5">
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        isRealtimeConnected ? "bg-emerald-500" : "bg-slate-400"
                                    }`}
                                />
                                {isRealtimeConnected ? "Terhubung langsung" : "Sinkronisasi berkala"}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span>SI-Mantap RSUD</span>
                        </div>
                    </div>
                </div>

                {/* Right Controls + Clock */}
                <div className="flex items-center gap-2.5 flex-wrap">
                    <button
                        type="button"
                        onClick={toggleSound}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                            soundEnabled
                                ? "bg-slate-900 border-slate-900 text-white hover:bg-slate-800"
                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                        {soundEnabled ? (
                            <Volume2 className="w-4 h-4" />
                        ) : (
                            <VolumeX className="w-4 h-4 text-slate-400" />
                        )}
                        <span>{soundEnabled ? "Suara Aktif" : "Aktifkan Suara"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        title="Layar Penuh"
                        className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer transition"
                    >
                        {isFullscreen ? (
                            <Minimize2 className="w-4 h-4" />
                        ) : (
                            <Maximize2 className="w-4 h-4" />
                        )}
                    </button>

                    <div className="pl-4 ml-1 border-l border-slate-200 text-right">
                        <div className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 tabular-nums leading-none">
                            {formattedTime}
                            <span className="text-base font-medium text-slate-400">:{formattedSeconds}</span>
                            <span className="text-xs font-semibold text-slate-400 ml-1.5">WIB</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">{formattedDate}</div>
                    </div>
                </div>
            </header>

            {/* Active TTS Banner */}
            {isSpeaking && currentText && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-2.5 flex items-center gap-2.5 text-blue-900">
                    <Radio className="w-4 h-4 text-blue-600 shrink-0 animate-pulse" />
                    <span className="text-sm font-medium truncate">{currentText}</span>
                </div>
            )}

            {/* 3-Column Board */}
            <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-0">
                <QueueColumn
                    title="Tiket Masuk"
                    subtitle="Menunggu penanganan teknisi"
                    count={data.summary.openCount}
                    tickets={data.queues.incoming}
                    dotColor="bg-amber-500"
                    countStyle="bg-amber-50 text-amber-800 border border-amber-200/80"
                    emptyIcon={<Inbox className="w-5 h-5" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Tidak ada antrian tiket masuk"
                />

                <QueueColumn
                    title="Sedang Diproses"
                    subtitle="Sedang ditangani di lapangan"
                    count={data.summary.inProgressCount}
                    tickets={data.queues.inProgress}
                    dotColor="bg-blue-600"
                    countStyle="bg-blue-50 text-blue-800 border border-blue-200/80"
                    emptyIcon={<Clock className="w-5 h-5" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Belum ada tiket yang sedang diproses"
                />

                <QueueColumn
                    title="Selesai Hari Ini"
                    subtitle="Tuntas ditangani hari ini"
                    count={data.summary.resolvedTodayCount}
                    tickets={data.queues.resolvedToday}
                    dotColor="bg-emerald-600"
                    countStyle="bg-emerald-50 text-emerald-800 border border-emerald-200/80"
                    emptyIcon={<CheckCircle2 className="w-5 h-5" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Belum ada tiket selesai hari ini"
                />
            </main>

            {/* Minimal Footer */}
            <footer className="px-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-4">
                    <span>Target SLA:</span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" /> Urgent 4j
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500" /> High 8j
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Medium 24j
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Low 48j
                    </span>
                </div>
                <span>Pelaporan WhatsApp: <strong className="font-semibold text-slate-700">#puntenIPSRS</strong></span>
            </footer>
        </div>
    );
}
