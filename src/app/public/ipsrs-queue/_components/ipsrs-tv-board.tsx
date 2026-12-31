"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Volume2,
    VolumeX,
    Maximize2,
    Minimize2,
    Wrench,
    Inbox,
    CheckCircle2,
    Clock,
    AlertOctagon,
    Wifi,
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
    accentColor: "amber" | "blue" | "emerald";
    icon: React.ReactNode;
    highlightedIds: Set<string>;
    emptyMessage: string;
}

function QueueColumn({
    title,
    subtitle,
    count,
    tickets,
    accentColor,
    icon,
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

    const headerColors = {
        amber: "border-amber-500/40 bg-amber-500/10 text-amber-300",
        blue: "border-sky-500/40 bg-sky-500/10 text-sky-300",
        emerald: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    }[accentColor];

    const badgeColors = {
        amber: "bg-amber-500 text-slate-950",
        blue: "bg-sky-500 text-slate-950",
        emerald: "bg-emerald-500 text-slate-950",
    }[accentColor];

    return (
        <section
            className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/50 overflow-hidden min-h-0"
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            onTouchStart={() => setIsPaused(true)}
            onTouchEnd={() => setIsPaused(false)}
        >
            <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${headerColors}`}>
                <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-slate-950/50 shrink-0">{icon}</div>
                    <div className="min-w-0">
                        <h2 className="text-xl font-extrabold tracking-tight text-white truncate">
                            {title}
                        </h2>
                        <p className="text-xs text-slate-300/80 truncate">{subtitle}</p>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {isOverflowing && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-950/60 text-slate-300 border border-slate-700">
                            {isPaused ? "Jeda" : "Auto-Roll"}
                        </span>
                    )}
                    <span
                        className={`text-2xl font-black px-3.5 py-1 rounded-xl tabular-nums ${badgeColors}`}
                    >
                        {count}
                    </span>
                </div>
            </div>

            <div
                ref={scrollRef}
                className="flex-1 p-4 space-y-3 overflow-y-auto [scrollbar-width:thin] [scrollbar-color:#334155_transparent]"
            >
                {tickets.length === 0 ? (
                    <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-slate-500 px-6">
                        <div className="w-12 h-12 rounded-full bg-slate-800/70 flex items-center justify-center mb-3">
                            {icon}
                        </div>
                        <p className="text-base font-medium text-slate-400">{emptyMessage}</p>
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

    // Polling fallback (every 20s)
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
                second: "2-digit",
                timeZone: "Asia/Jakarta",
            }),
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
        <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-slate-950 text-slate-100 flex flex-col p-4 lg:p-6 gap-4 select-none">
            {/* Top Header Bar */}
            <header className="rounded-2xl border border-slate-800 bg-slate-900/90 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-lg">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                        <Wrench className="w-7 h-7" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2.5">
                            <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-white">
                                ANTRIAN LAYANAN IPSRS
                            </h1>
                            {data.summary.urgentOpenCount > 0 && (
                                <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-red-600 text-white text-xs font-bold animate-pulse">
                                    <AlertOctagon className="w-3.5 h-3.5" />
                                    {data.summary.urgentOpenCount} URGENT
                                </span>
                            )}
                        </div>
                        <p className="text-sm text-slate-400">
                            Instalasi Pemeliharaan Sarana & Prasarana Rumah Sakit — SI-Mantap
                        </p>
                    </div>
                </div>

                {/* Right Controls + Clock */}
                <div className="flex items-center gap-3 flex-wrap">
                    <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                            isRealtimeConnected
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                                : "bg-slate-800 border-slate-700 text-slate-300"
                        }`}
                    >
                        <Wifi className="w-3.5 h-3.5" />
                        <span>{isRealtimeConnected ? "LIVE REALTIME" : "AUTO SYNC 8s"}</span>
                    </div>

                    <button
                        type="button"
                        onClick={toggleSound}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm font-semibold transition cursor-pointer ${
                            soundEnabled
                                ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30"
                                : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                        }`}
                    >
                        {soundEnabled ? (
                            <Volume2 className="w-4 h-4 text-cyan-300" />
                        ) : (
                            <VolumeX className="w-4 h-4 text-slate-400" />
                        )}
                        <span>{soundEnabled ? "Suara TTS Aktif" : "Aktifkan Suara TTS"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        title="Toggle Fullscreen"
                        className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 cursor-pointer"
                    >
                        {isFullscreen ? (
                            <Minimize2 className="w-4 h-4" />
                        ) : (
                            <Maximize2 className="w-4 h-4" />
                        )}
                    </button>

                    <div className="pl-3 border-l border-slate-800 text-right">
                        <div className="text-2xl lg:text-3xl font-mono font-black text-white tabular-nums leading-none">
                            {formattedTime} <span className="text-sm font-bold text-slate-400">WIB</span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1">{formattedDate}</div>
                    </div>
                </div>
            </header>

            {/* Active TTS Announcement Banner */}
            {isSpeaking && currentText && (
                <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 flex items-center gap-3 text-cyan-200 animate-pulse">
                    <Radio className="w-5 h-5 text-cyan-400 shrink-0" />
                    <span className="text-sm lg:text-base font-semibold truncate">
                        Pengumuman Suara: {currentText}
                    </span>
                </div>
            )}

            {/* 3-Column Queue Board */}
            <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-0">
                <QueueColumn
                    title="Tiket Masuk"
                    subtitle="Menunggu penanganan teknisi"
                    count={data.summary.openCount}
                    tickets={data.queues.incoming}
                    accentColor="amber"
                    icon={<Inbox className="w-6 h-6 text-amber-400" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Tidak ada antrian tiket masuk"
                />

                <QueueColumn
                    title="Sedang Diproses"
                    subtitle="Sedang ditangani di lapangan"
                    count={data.summary.inProgressCount}
                    tickets={data.queues.inProgress}
                    accentColor="blue"
                    icon={<Clock className="w-6 h-6 text-sky-400" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Belum ada tiket yang sedang diproses"
                />

                <QueueColumn
                    title="Selesai Hari Ini"
                    subtitle="Tiket tuntas ditangani hari ini"
                    count={data.summary.resolvedTodayCount}
                    tickets={data.queues.resolvedToday}
                    accentColor="emerald"
                    icon={<CheckCircle2 className="w-6 h-6 text-emerald-400" />}
                    highlightedIds={highlightedIds}
                    emptyMessage="Belum ada tiket selesai hari ini"
                />
            </main>

            {/* Footer Ticker */}
            <footer className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                    Prioritas Penanganan: <strong className="text-red-400">Urgent (4j)</strong> •{" "}
                    <strong className="text-orange-400">High (8j)</strong> •{" "}
                    <strong className="text-amber-300">Medium (24j)</strong> •{" "}
                    <strong className="text-sky-300">Low (48j)</strong>
                </span>
                <span>Lapor Gangguan Sarana & Prasarana: #puntenIPSRS</span>
            </footer>
        </div>
    );
}
