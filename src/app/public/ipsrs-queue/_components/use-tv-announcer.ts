"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AnnouncementItem {
    id: string;
    text: string;
}

const DIGIT_WORDS: Record<string, string> = {
    "0": "nol",
    "1": "satu",
    "2": "dua",
    "3": "tiga",
    "4": "empat",
    "5": "lima",
    "6": "enam",
    "7": "tujuh",
    "8": "delapan",
    "9": "sembilan",
};

const ONES = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];

function numberToIndonesianWords(n: number): string {
    if (n === 0) return "nol";
    if (n < 12) return ONES[n];
    if (n < 20) return `${ONES[n - 10]} belas`;
    if (n < 100) {
        const tens = Math.floor(n / 10);
        const rem = n % 10;
        return rem > 0 ? `${ONES[tens]} puluh ${ONES[rem]}` : `${ONES[tens]} puluh`;
    }
    if (n < 200) {
        const rem = n % 100;
        return rem > 0 ? `seratus ${numberToIndonesianWords(rem)}` : "seratus";
    }
    if (n < 1000) {
        const hundreds = Math.floor(n / 100);
        const rem = n % 100;
        return rem > 0 ? `${ONES[hundreds]} ratus ${numberToIndonesianWords(rem)}` : `${ONES[hundreds]} ratus`;
    }
    if (n < 2000) {
        const rem = n % 1000;
        return rem > 0 ? `seribu ${numberToIndonesianWords(rem)}` : "seribu";
    }
    if (n < 10000) {
        const thousands = Math.floor(n / 1000);
        const rem = n % 1000;
        return rem > 0 ? `${ONES[thousands]} ribu ${numberToIndonesianWords(rem)}` : `${ONES[thousands]} ribu`;
    }
    return String(n)
        .split("")
        .map((d) => DIGIT_WORDS[d] ?? d)
        .join(", ");
}

/**
 * Converts numbers and alphanumeric codes into explicit Indonesian words
 * so TTS engines pronounce every digit and code clearly.
 */
function formatIndonesianTtsText(raw: string): string {
    return raw
        .replace(/#/g, " nomor ")
        .replace(/\//g, " garis miring ")
        .replace(/&/g, " dan ")
        .replace(/\b[A-Za-z0-9]*\d[A-Za-z0-9]*\b/g, (token) => {
            // Pure digits -> terbilang (or digit-by-digit if >= 5 digits)
            if (/^\d+$/.test(token)) {
                if (token.length >= 5 || (token.length > 1 && token.startsWith("0"))) {
                    return token
                        .split("")
                        .map((d) => DIGIT_WORDS[d] ?? d)
                        .join(", ");
                }
                return numberToIndonesianWords(Number.parseInt(token, 10));
            }
            // Mixed alphanumeric code (e.g. 8F3A12) -> spell out slowly
            return token
                .toUpperCase()
                .split("")
                .map((ch) => DIGIT_WORDS[ch] ?? ch)
                .join(", ");
        })
        .replace(/\s+/g, " ")
        .trim();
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

function pickIndonesianFemaleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
    const idVoices = voices.filter((v) => v.lang.toLowerCase().includes("id"));
    if (idVoices.length === 0) return undefined;

    const femaleKeywords = ["gadis", "damayanti", "female", "wanita", "perempuan", "google bahasa indonesia"];
    const femaleMatch = idVoices.find((v) =>
        femaleKeywords.some((kw) => v.name.toLowerCase().includes(kw))
    );
    return femaleMatch || idVoices[0];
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
        utterance.rate = 0.72;
        utterance.pitch = 1.08;

        const voices = window.speechSynthesis.getVoices();
        const idVoice = pickIndonesianFemaleVoice(voices);
        if (idVoice) {
            utterance.voice = idVoice;
        }

        const safetyTimer = setTimeout(resolve, 25000);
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

async function speakText(rawText: string): Promise<void> {
    const text = formatIndonesianTtsText(rawText);
    await playNotificationChime();

    // Prefer Indonesian female browser voice when available (guaranteed female + exact slow rate)
    if (typeof window !== "undefined" && window.speechSynthesis) {
        const voices = window.speechSynthesis.getVoices();
        const femaleVoice = pickIndonesianFemaleVoice(voices);
        if (femaleVoice) {
            await speakWithWebSpeech(text);
            return;
        }
    }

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
                audio.playbackRate = 0.78;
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
