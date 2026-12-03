"use client";

import { useEffect, useRef, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
    AlertCircle,
    CheckCircle2,
    Laptop,
    Loader2,
    MapPin,
    Mic,
    RotateCcw,
    Send,
    Sparkles,
    Square,
    User,
    Wrench,
} from "lucide-react";

export interface VoiceCreatedTicket {
    id: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    assigneeName: string | null;
    requesterName: string | null;
    locationName: string | null;
    assetLabel: string | null;
}

interface VoiceTicketDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onTicketCreated: (ticket: VoiceCreatedTicket) => void;
}

const MAX_RECORDING_SECONDS = 60;

const CATEGORY_LABELS: Record<string, string> = {
    hardware: "Hardware",
    software: "Software",
    data: "Data",
    network: "Jaringan",
};

const PRIORITY_BADGES: Record<string, { label: string; className: string }> = {
    urgent: {
        label: "Mendesak (SLA ≤ 4 Jam)",
        className: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/40",
    },
    high: {
        label: "Tinggi (SLA ≤ 8 Jam)",
        className: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/40",
    },
    medium: {
        label: "Sedang (SLA ≤ 24 Jam)",
        className: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/40",
    },
    low: {
        label: "Rendah (SLA ≤ 48 Jam)",
        className: "bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/40",
    },
};

function formatTimer(seconds: number): string {
    const m = String(Math.floor(seconds / 60)).padStart(2, "0");
    const s = String(seconds % 60).padStart(2, "0");
    return `${m}:${s}`;
}

export function VoiceTicketDialog({
    open,
    onOpenChange,
    onTicketCreated,
}: VoiceTicketDialogProps) {
    const [phase, setPhase] = useState<"idle" | "recording" | "processing" | "success">("idle");
    const [seconds, setSeconds] = useState(0);
    const [textMode, setTextMode] = useState(false);
    const [manualText, setManualText] = useState("");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [createdData, setCreatedData] = useState<{
        transcript: string;
        reasoning: string | null;
        ticket: VoiceCreatedTicket;
    } | null>(null);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const chunksRef = useRef<BlobPart[]>([]);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const shouldSubmitOnStopRef = useRef<boolean>(false);

    const stopStreamsAndTimer = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        mediaRecorderRef.current = null;
    };

    const resetState = () => {
        shouldSubmitOnStopRef.current = false;
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
        }
        stopStreamsAndTimer();
        setPhase("idle");
        setSeconds(0);
        setTextMode(false);
        setManualText("");
        setErrorMessage(null);
        setCreatedData(null);
    };

    useEffect(() => {
        if (!open) {
            resetState();
        }
        return () => {
            shouldSubmitOnStopRef.current = false;
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
                mediaRecorderRef.current.stop();
            }
            stopStreamsAndTimer();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const submitAudioBlob = async (blob: Blob, mimeType: string) => {
        setPhase("processing");
        setErrorMessage(null);

        try {
            const ext = mimeType.includes("mp4")
                ? "mp4"
                : mimeType.includes("ogg")
                  ? "ogg"
                  : "webm";
            const file = new File([blob], `voice-ticket.${ext}`, { type: mimeType });
            const formData = new FormData();
            formData.append("audio", file);

            const res = await fetch("/api/ai/voice-ticket", {
                method: "POST",
                body: formData,
            });

            const data = (await res.json()) as {
                success?: boolean;
                error?: string;
                transcript?: string;
                reasoning?: string | null;
                ticket?: VoiceCreatedTicket;
            };

            if (!res.ok || !data.success || !data.ticket) {
                throw new Error(data.error || "Gagal memproses tiket suara.");
            }

            setCreatedData({
                transcript: data.transcript || "",
                reasoning: data.reasoning || null,
                ticket: data.ticket,
            });
            setPhase("success");
            toast.success(`Tiket "${data.ticket.title}" berhasil dibuat otomatis!`);
            onTicketCreated(data.ticket);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal memproses tiket suara.";
            setErrorMessage(msg);
            setPhase("idle");
        }
    };

    const startRecording = async () => {
        setErrorMessage(null);
        setCreatedData(null);

        if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            setErrorMessage("Browser tidak mendukung akses mikrofon. Gunakan mode ketik cepat.");
            setTextMode(true);
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            chunksRef.current = [];

            const preferredTypes = [
                "audio/webm;codecs=opus",
                "audio/webm",
                "audio/mp4",
                "audio/ogg;codecs=opus",
            ];
            const mimeType =
                preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || "";

            const recorder = mimeType
                ? new MediaRecorder(stream, { mimeType })
                : new MediaRecorder(stream);

            mediaRecorderRef.current = recorder;
            shouldSubmitOnStopRef.current = true;

            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) {
                    chunksRef.current.push(e.data);
                }
            };

            recorder.onstop = () => {
                const actualMime = recorder.mimeType || mimeType || "audio/webm";
                const blob = new Blob(chunksRef.current, { type: actualMime });
                const shouldSubmit = shouldSubmitOnStopRef.current;
                stopStreamsAndTimer();

                if (!shouldSubmit) return;
                if (blob.size < 1000) {
                    setErrorMessage("Rekaman terlalu singkat. Mohon ulangi lebih jelas.");
                    setPhase("idle");
                    return;
                }
                void submitAudioBlob(blob, actualMime);
            };

            recorder.start(250);
            setSeconds(0);
            setPhase("recording");

            timerRef.current = setInterval(() => {
                setSeconds((prev) => {
                    const next = prev + 1;
                    if (next >= MAX_RECORDING_SECONDS) {
                        stopAndCreate();
                    }
                    return next;
                });
            }, 1000);
        } catch (err) {
            console.error("Microphone error:", err);
            stopStreamsAndTimer();
            setErrorMessage(
                "Izin mikrofon ditolak atau perangkat tidak ditemukan. Anda dapat menggunakan mode ketik cepat di bawah."
            );
            setTextMode(true);
            setPhase("idle");
        }
    };

    const stopAndCreate = () => {
        shouldSubmitOnStopRef.current = true;
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
        }
    };

    const cancelRecording = () => {
        shouldSubmitOnStopRef.current = false;
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            mediaRecorderRef.current.stop();
        } else {
            stopStreamsAndTimer();
        }
        setSeconds(0);
        setPhase("idle");
    };

    const handleSubmitManualText = async () => {
        const cleaned = manualText.trim();
        if (cleaned.length < 5) {
            toast.error("Mohon ketik kendala minimal 5 karakter.");
            return;
        }

        setPhase("processing");
        setErrorMessage(null);
        try {
            const res = await fetch("/api/ai/voice-ticket", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: cleaned }),
            });
            const data = (await res.json()) as {
                success?: boolean;
                error?: string;
                transcript?: string;
                reasoning?: string | null;
                ticket?: VoiceCreatedTicket;
            };
            if (!res.ok || !data.success || !data.ticket) {
                throw new Error(data.error || "Gagal membuat tiket.");
            }
            setCreatedData({
                transcript: data.transcript || cleaned,
                reasoning: data.reasoning || null,
                ticket: data.ticket,
            });
            setPhase("success");
            toast.success(`Tiket "${data.ticket.title}" berhasil dibuat otomatis!`);
            onTicketCreated(data.ticket);
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Gagal membuat tiket.");
            setPhase("idle");
        }
    };

    const priorityCfg = createdData
        ? PRIORITY_BADGES[createdData.ticket.priority] || PRIORITY_BADGES.medium
        : null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[540px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                            <Mic className="h-4 w-4" />
                        </div>
                        Buat Tiket Otomatis dengan Suara AI
                    </DialogTitle>
                    <DialogDescription>
                        Sebutkan kendala, lokasi/ruangan, nama pelapor, dan perangkat — tiket
                        langsung terbuat otomatis tanpa mengisi form.
                    </DialogDescription>
                </DialogHeader>

                {errorMessage && (
                    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{errorMessage}</span>
                    </div>
                )}

                {/* PHASE: IDLE / RECORDING */}
                {(phase === "idle" || phase === "recording") && !textMode && (
                    <div className="py-4 space-y-5">
                        <div className="rounded-2xl border bg-muted/20 p-6 flex flex-col items-center text-center gap-4">
                            {phase === "recording" ? (
                                <>
                                    <div className="relative flex items-center justify-center">
                                        <span className="absolute inline-flex h-20 w-20 rounded-full bg-red-500/25 animate-ping" />
                                        <div className="relative h-16 w-16 rounded-full bg-red-500 text-white flex items-center justify-center shadow-lg">
                                            <Mic className="h-7 w-7" />
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-2xl font-bold font-mono tracking-wider text-red-600 dark:text-red-400">
                                            {formatTimer(seconds)}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Sedang merekam... (maks. {MAX_RECORDING_SECONDS} detik)
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={cancelRecording}
                                        >
                                            Batal
                                        </Button>
                                        <Button
                                            type="button"
                                            onClick={stopAndCreate}
                                            className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
                                        >
                                            <Square className="h-3.5 w-3.5 fill-current" />
                                            Stop &amp; Buat Tiket
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={startRecording}
                                        className="h-16 w-16 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                                        title="Mulai Rekam Suara"
                                    >
                                        <Mic className="h-7 w-7" />
                                    </button>
                                    <div className="space-y-1.5">
                                        <p className="text-sm font-semibold">
                                            Klik Mikrofon &amp; Mulai Berbicara
                                        </p>
                                        <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
                                            Contoh:{" "}
                                            <span className="italic">
                                                &ldquo;Printer Epson di Farmasi tintanya habis,
                                                pelapor Bu Vina, tolong segera hari ini.&rdquo;
                                            </span>
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        onClick={startRecording}
                                        className="gap-2"
                                    >
                                        <Mic className="h-4 w-4" />
                                        Mulai Rekam Suara
                                    </Button>
                                </>
                            )}
                        </div>

                        {phase === "idle" && (
                            <div className="text-center">
                                <button
                                    type="button"
                                    onClick={() => setTextMode(true)}
                                    className="text-xs text-muted-foreground hover:text-primary underline cursor-pointer"
                                >
                                    Tidak ada mikrofon? Ketik kalimat bebas &amp; biar AI yang buat
                                    tiket
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* PHASE: QUICK TEXT FALLBACK */}
                {phase === "idle" && textMode && (
                    <div className="space-y-4 py-2">
                        <div className="space-y-2">
                            <Textarea
                                rows={4}
                                placeholder="Ketik kendala secara bebas, contoh: WiFi di IGD putus total sejak pagi, tolong segera ditangani..."
                                value={manualText}
                                onChange={(e) => setManualText(e.target.value)}
                                autoFocus
                            />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                            <button
                                type="button"
                                onClick={() => setTextMode(false)}
                                className="text-xs text-muted-foreground hover:text-primary underline cursor-pointer"
                            >
                                Kembali ke Rekam Suara
                            </button>
                            <Button
                                type="button"
                                onClick={handleSubmitManualText}
                                disabled={manualText.trim().length < 5}
                                className="gap-1.5"
                            >
                                <Send className="h-3.5 w-3.5" />
                                Buat Tiket Otomatis
                            </Button>
                        </div>
                    </div>
                )}

                {/* PHASE: PROCESSING */}
                {phase === "processing" && (
                    <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                        <div className="relative flex items-center justify-center">
                            <Loader2 className="h-10 w-10 animate-spin text-primary" />
                            <Sparkles className="h-4 w-4 text-primary absolute" />
                        </div>
                        <div className="space-y-1">
                            <p className="text-sm font-semibold">
                                Memproses Suara &amp; Membuat Tiket...
                            </p>
                            <p className="text-xs text-muted-foreground">
                                AI sedang mentranskrip, menentukan kategori/prioritas SLA, mencocokkan
                                aset, dan menugaskan teknisi.
                            </p>
                        </div>
                    </div>
                )}

                {/* PHASE: SUCCESS */}
                {phase === "success" && createdData && (
                    <div className="space-y-4 py-2">
                        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex items-start gap-2.5 text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                            <div className="text-xs space-y-0.5">
                                <p className="font-semibold text-sm">
                                    Tiket Berhasil Dibuat Otomatis!
                                </p>
                                <p className="opacity-90">
                                    &ldquo;{createdData.transcript}&rdquo;
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl border bg-card p-4 space-y-3 text-sm">
                            <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Judul Tiket</p>
                                <p className="font-semibold">{createdData.ticket.title}</p>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Badge variant="secondary">
                                    Kategori:{" "}
                                    {CATEGORY_LABELS[createdData.ticket.category] ||
                                        createdData.ticket.category}
                                </Badge>
                                {priorityCfg && (
                                    <Badge variant="outline" className={priorityCfg.className}>
                                        {priorityCfg.label}
                                    </Badge>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <User className="h-3.5 w-3.5 shrink-0" />
                                    <span>
                                        Pelapor:{" "}
                                        <strong className="text-foreground">
                                            {createdData.ticket.requesterName || "-"}
                                        </strong>
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <Wrench className="h-3.5 w-3.5 shrink-0" />
                                    <span>
                                        Teknisi:{" "}
                                        <strong className="text-foreground">
                                            {createdData.ticket.assigneeName || "Menunggu"}
                                        </strong>
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                                    <span>
                                        Lokasi:{" "}
                                        <strong className="text-foreground">
                                            {createdData.ticket.locationName || "-"}
                                        </strong>
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <Laptop className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">
                                        Aset:{" "}
                                        <strong className="text-foreground">
                                            {createdData.ticket.assetLabel || "Tidak spesifik"}
                                        </strong>
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => resetState()}
                                className="gap-1.5"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Rekam Tiket Lagi
                            </Button>
                            <Button type="button" onClick={() => onOpenChange(false)}>
                                Selesai
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
