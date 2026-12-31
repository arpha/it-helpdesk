"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AnnouncementItem {
    id: string;
    text: string;
}

function playNotificationChime(): Promise<void> {
    return new Promise((resolve) => {
        try {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) {
                resolve();
                return;
            }
            const ctx = new AudioCtx();
            const now = ctx.currentTime;

            const playTone = (freq: number, start: number, duration: number, peak = 0.22) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = "triangle";
                osc.frequency.setValueAtTime(freq, start);
                gain.gain.setValueAtTime(0.001, start);
                gain.gain.exponentialRampToValueAtTime(peak, start + 0.03);
                gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(start);
                osc.stop(start + duration);
            };

            // Pleasant 4-note announcement chime (C5 - E5 - G5 - C6)
            playTone(523.25, now, 0.28);
            playTone(659.25, now + 0.22, 0.28);
            playTone(783.99, now + 0.44, 0.28);
            playTone(1046.5, now + 0.66, 0.55, 0.26);

            // Wait for chime + brief 350ms pause before speaking
            setTimeout(() => {
                ctx.close().catch(() => {});
                resolve();
            }, 1550);
        } catch {
            resolve();
        }
    });
}

function speakWithWebSpeech(text: string): Promise<void> {
    return new Promise((resolve) => {
        if (typeof window === "undefined" || !window.speechSynthesis) {
            resolve();
            return;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "id-ID";
        utterance.rate = 0.85;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const idVoice = voices.find((v) => v.lang.toLowerCase().includes("id"));
        if (idVoice) {
            utterance.voice = idVoice;
        }

        const safetyTimer = setTimeout(resolve, 20000);
        utterance.onend = () => {
            clearTimeout(safetyTimer);
            resolve();
        };
        utterance.onerror = () => {
            clearTimeout(safetyTimer);
            resolve();
        };
        window.speechSynthesis.speak(utterance);
    });
}

async function speakText(text: string): Promise<void> {
    await playNotificationChime();
    try {
        const res = await fetch("/api/ai/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text }),
        });

        const contentType = res.headers.get("Content-Type") || "";
        if (res.ok && contentType.includes("audio")) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            await new Promise<void>((resolve) => {
                const audio = new Audio(blobUrl);
                audio.playbackRate = 0.9;
                const cleanup = () => {
                    URL.revokeObjectURL(blobUrl);
                    resolve();
                };
                audio.onended = cleanup;
                audio.onerror = () => {
                    URL.revokeObjectURL(blobUrl);
                    speakWithWebSpeech(text).then(resolve);
                };
                audio.play().catch(() => {
                    URL.revokeObjectURL(blobUrl);
                    speakWithWebSpeech(text).then(resolve);
                });
            });
            return;
        }
    } catch {
        // Fall through to Web Speech API
    }

    await speakWithWebSpeech(text);
}

/**
 * Sequential TTS announcement queue for the IPSRS TV display.
 * Uses /api/ai/tts with automatic fallback to browser speechSynthesis (id-ID).
 */
export function useTvAnnouncer() {
    const [soundEnabled, setSoundEnabled] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [currentText, setCurrentText] = useState<string | null>(null);
    const queueRef = useRef<AnnouncementItem[]>([]);
    const processingRef = useRef(false);
    const soundEnabledRef = useRef(false);

    useEffect(() => {
        soundEnabledRef.current = soundEnabled;
    }, [soundEnabled]);

    const processQueue = useCallback(async () => {
        if (processingRef.current || !soundEnabledRef.current) return;
        const next = queueRef.current.shift();
        if (!next) {
            setIsSpeaking(false);
            setCurrentText(null);
            return;
        }

        processingRef.current = true;
        setIsSpeaking(true);
        setCurrentText(next.text);

        await speakText(next.text);

        processingRef.current = false;
        if (queueRef.current.length > 0 && soundEnabledRef.current) {
            void processQueue();
        } else {
            setIsSpeaking(false);
            setCurrentText(null);
        }
    }, []);

    const enqueueAnnouncement = useCallback(
        (id: string, text: string) => {
            if (!soundEnabledRef.current) return;
            queueRef.current.push({ id, text });
            if (queueRef.current.length > 10) {
                queueRef.current = queueRef.current.slice(-10);
            }
            void processQueue();
        },
        [processQueue]
    );

    const toggleSound = useCallback(() => {
        setSoundEnabled((prev) => {
            const next = !prev;
            soundEnabledRef.current = next;
            if (!next) {
                queueRef.current = [];
                if (typeof window !== "undefined" && window.speechSynthesis) {
                    window.speechSynthesis.cancel();
                }
                setIsSpeaking(false);
                setCurrentText(null);
            } else {
                queueRef.current.push({
                    id: `init-${Date.now()}`,
                    text: "Suara pengumuman antrian IPSRS aktif.",
                });
                void processQueue();
            }
            return next;
        });
    }, [processQueue]);

    return {
        soundEnabled,
        toggleSound,
        isSpeaking,
        currentText,
        enqueueAnnouncement,
    };
}
