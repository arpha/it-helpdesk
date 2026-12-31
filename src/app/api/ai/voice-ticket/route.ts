import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTicket } from "@/app/(dashboard)/tickets/actions";
import { getServerUnitScope } from "@/lib/unit-scope-server";
import { UnitScope } from "@/lib/unit-scope";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = ["hardware", "software", "data", "network"] as const;
const VALID_PRIORITIES = ["low", "medium", "high", "urgent"] as const;

type TicketCategory = string;
type TicketPriority = (typeof VALID_PRIORITIES)[number];

interface ProfileRow {
    id: string;
    full_name: string | null;
    username: string | null;
}

interface LocationRow {
    id: string;
    name: string;
}

interface AssetRow {
    id: string;
    asset_code: string;
    name: string;
    serial_number: string | null;
    location?: string | null;
    location_id: string | null;
    assigned_to: string | null;
    status: string;
}

interface AIExtractionResult {
    corrected_transcript?: string;
    title: string;
    description: string;
    category: TicketCategory;
    priority: TicketPriority;
    requester_id: string | null;
    requester_name?: string | null;
    location_id: string | null;
    asset_id: string | null;
    reasoning?: string;
}

function normalizeText(value: string | null | undefined): string {
    return (value || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function tokenize(text: string): string[] {
    const stopWords = new Set([
        "di",
        "ke",
        "dari",
        "yang",
        "dan",
        "atau",
        "ada",
        "ini",
        "itu",
        "tolong",
        "buat",
        "buatkan",
        "tiket",
        "ticket",
        "laporan",
        "bahwa",
        "kendala",
        "masalah",
        "error",
        "rusak",
        "tidak",
        "bisa",
        "nya",
        "untuk",
        "pada",
        "ruang",
        "ruangan",
        "unit",
        "bagian",
        "bu",
        "pak",
        "ibu",
        "bapak",
        "mas",
        "mbak",
        "habis",
        "mati",
        "putus",
        "segera",
        "hari",
    ]);
    return normalizeText(text)
        .replace(/-/g, " ")
        .split(" ")
        .filter((t) => t.length >= 2 && !stopWords.has(t));
}

function levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j++) {
            const temp = dp[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
            prev = temp;
        }
    }
    return dp[n];
}

function stripHonorifics(name: string): string {
    return normalizeText(name)
        .replace(/\b(ibu|bu|bapak|pak|mas|mbak|kak|dr|dokter|ns|ners|suster)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Bangun prompt kosakata rumah sakit + model perangkat/lokasi nyata dari DB
 * agar Whisper lebih akurat mengenali kode huruf/angka seperti "LQ-310", "L3110", "IGD", dll.
 */
function buildWhisperPrompt(locations: LocationRow[], assets: AssetRow[]): string {
    const uniqueAssetTerms = Array.from(
        new Set(
            assets
                .map((a) => a.name.trim())
                .filter(Boolean)
                .slice(0, 20)
        )
    );
    const uniqueLocations = locations
        .map((l) => l.name.trim())
        .filter(Boolean)
        .slice(0, 15);

    const baseTerms =
        "Laporan kendala IT rumah sakit: SIMRS, SEP, BPJS, Epson LQ-310, LX-310, L3110, L3210, pita printer, tinta, toner, paper jam, jaringan WiFi, LAN, PC, laptop, UPS, fingerprint, Admission IGD, Farmasi, Poliklinik, kode aset AST.";

    const dynamicTerms = [...uniqueAssetTerms, ...uniqueLocations].join(", ");
    const full = dynamicTerms ? `${baseTerms} Perangkat & ruangan: ${dynamicTerms}.` : baseTerms;
    // Whisper prompt ideal <= ~600 karakter
    return full.slice(0, 600);
}

async function transcribeWithGroqWhisper(
    audioFile: File,
    whisperPrompt: string
): Promise<string> {
    const apiKey = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY;
    if (!apiKey) {
        throw new Error("GROQ_API_KEY belum dikonfigurasi untuk transkripsi suara.");
    }

    const whisperModels = ["whisper-large-v3", "whisper-large-v3-turbo"];
    let lastError = "";

    for (const model of whisperModels) {
        const whisperForm = new FormData();
        whisperForm.append("file", audioFile, audioFile.name || "voice-ticket.webm");
        whisperForm.append("model", model);
        whisperForm.append("language", "id");
        whisperForm.append("temperature", "0");
        whisperForm.append("response_format", "json");
        whisperForm.append("prompt", whisperPrompt);

        const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
            },
            body: whisperForm,
        });

        if (res.ok) {
            const data = (await res.json()) as { text?: string };
            const text = (data.text || "").trim();
            if (text) return text;
        } else {
            lastError = `Whisper ${model} (${res.status}): ${await res.text()}`;
            console.warn(lastError);
        }
    }

    throw new Error(lastError || "Gagal transkripsi suara via Groq Whisper.");
}

function findBestProfileMatch(
    hint: string | null | undefined,
    transcript: string,
    profiles: ProfileRow[]
): ProfileRow | null {
    const cleanHint = stripHonorifics(hint || "");
    const normTranscript = normalizeText(transcript);
    const searchTokens = cleanHint
        ? cleanHint.split(" ").filter((t) => t.length >= 2)
        : tokenize(transcript);

    if (searchTokens.length === 0) return null;

    const scored = profiles
        .map((p) => {
            const fullName = normalizeText(p.full_name);
            const username = normalizeText(p.username);
            if (!fullName && !username) return { profile: p, score: 0, matchedWords: 0 };

            const nameWords = fullName.split(" ").filter((w) => w.length >= 2);
            let score = 0;
            let matchedWords = 0;

            if (cleanHint && fullName === cleanHint) score += 120;
            if (fullName && normTranscript.includes(fullName) && fullName.length >= 5) {
                score += 90;
            }
            if (cleanHint && fullName.includes(cleanHint) && cleanHint.length >= 4) {
                score += 60;
            }

            for (const tk of searchTokens) {
                if (nameWords.includes(tk)) {
                    score += 15;
                    matchedWords++;
                } else if (fullName.includes(tk) || username.includes(tk)) {
                    score += tk.length >= 4 ? 8 : 3;
                    if (tk.length >= 4) matchedWords++;
                } else if (tk.length >= 4) {
                    const hasFuzzy = nameWords.some(
                        (w) => Math.abs(w.length - tk.length) <= 1 && levenshtein(w, tk) <= 1
                    );
                    if (hasFuzzy) {
                        score += 6;
                        matchedWords++;
                    }
                }
            }

            return { profile: p, score, matchedWords };
        })
        .filter((x) => x.score >= 12 || (x.matchedWords >= 2 && x.score >= 10))
        .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;
    if (scored.length === 1) return scored[0].profile;
    if (scored[0].score > scored[1].score || cleanHint) {
        return scored[0].profile;
    }
    return null;
}

const GENERIC_LOCATION_WORDS = new Set([
    "ruang",
    "ruangan",
    "unit",
    "bagian",
    "instalasi",
    "poli",
]);

const GENERIC_DEVICE_WORDS = new Set([
    "printer",
    "laptop",
    "komputer",
    "monitor",
    "scanner",
    "keyboard",
    "mouse",
    "router",
    "switch",
    "kabel",
    "server",
    "pc",
    "ups",
    "fingerprint",
    "telepon",
    "mesin",
]);

function isModelCodeToken(token: string): boolean {
    return /^(?=.*\d)[a-z0-9-]+$/i.test(token);
}

function extractJoinedModelTokens(text: string): string[] {
    const joined: string[] = [];
    const normalized = normalizeText(text);
    const matches = normalized.matchAll(/\b([a-z]{1,4})[\s-]+(\d{2,5})\b/gi);
    for (const match of matches) {
        joined.push(`${match[1]}${match[2]}`.toLowerCase());
    }
    return joined;
}

function findBestLocationMatch(
    transcript: string,
    locations: LocationRow[]
): LocationRow | null {
    const normTranscript = normalizeText(transcript);
    const tokens = tokenize(transcript);

    const scored = locations
        .map((l) => {
            const normName = normalizeText(l.name);
            const locWords = normName.split(" ").filter((w) => w.length >= 2);
            const significantWords = locWords.filter((w) => !GENERIC_LOCATION_WORDS.has(w));
            const wordsToCheck = significantWords.length > 0 ? significantWords : locWords;

            let score = 0;
            let matchedWords = 0;

            if (normName && normTranscript.includes(normName)) {
                score += 30;
                if (
                    normTranscript.includes(`di ${normName}`) ||
                    normTranscript.includes(`ke ${normName}`)
                ) {
                    score += 10;
                }
            }

            for (const w of wordsToCheck) {
                if (tokens.includes(w)) {
                    score += 10;
                    matchedWords++;
                }
            }

            if (wordsToCheck.length > 0 && matchedWords === wordsToCheck.length) {
                score += 12 + Math.max(0, 4 - wordsToCheck.length);
            }

            return { location: l, score };
        })
        .filter((x) => x.score >= 10)
        .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;
    if (scored.length === 1 || scored[0].score > scored[1].score) {
        return scored[0].location;
    }
    return null;
}

function selectCandidateContext(
    transcript: string,
    profiles: ProfileRow[],
    locations: LocationRow[],
    assets: AssetRow[]
) {
    const normTranscript = normalizeText(transcript);
    const compactTranscript = normTranscript.replace(/[\s-]+/g, "");
    const tokens = Array.from(
        new Set([...tokenize(transcript), ...extractJoinedModelTokens(transcript)])
    );
    const locationMap = new Map(locations.map((l) => [l.id, l.name]));
    const profileMap = new Map(
        profiles.map((p) => [p.id, p.full_name || p.username || ""])
    );

    const exactCodeMatch = assets.find((a) => {
        const normCode = normalizeText(a.asset_code);
        return (
            Boolean(normCode) &&
            (normTranscript.includes(normCode) ||
                compactTranscript.includes(normCode.replace(/[\s-]+/g, "")))
        );
    });

    const scoredAssets = assets
        .map((a) => {
            const locName = (a.location_id ? locationMap.get(a.location_id) : "") || a.location || "";
            const holderName = a.assigned_to ? profileMap.get(a.assigned_to) || "" : "";
            const haystack = normalizeText(
                `${a.asset_code} ${a.name} ${a.serial_number || ""} ${locName} ${holderName}`
            ).replace(/-/g, " ");
            const haystackWords = haystack.split(" ").filter(Boolean);
            const compactHaystack = haystack.replace(/\s+/g, "");

            let score = 0;
            if (exactCodeMatch && exactCodeMatch.id === a.id) score += 100;
            if (
                a.serial_number &&
                normalizeText(a.serial_number).length >= 5 &&
                normTranscript.includes(normalizeText(a.serial_number))
            ) {
                score += 80;
            }

            for (const tk of tokens) {
                if (isModelCodeToken(tk)) {
                    // Kode model/seri (mis. G4770, LQ310, L3110) bobotnya jauh lebih tinggi
                    // dibanding kata umum seperti "printer" agar tidak kalah atau seri skor.
                    if (haystackWords.includes(tk) || compactHaystack.includes(tk)) {
                        score += 28;
                    } else if (haystack.includes(tk)) {
                        score += 18;
                    } else {
                        const fuzzyModel = haystackWords.some(
                            (w) =>
                                isModelCodeToken(w) &&
                                w.length === tk.length &&
                                levenshtein(w, tk) <= 1
                        );
                        if (fuzzyModel) score += 12;
                    }
                } else if (!GENERIC_DEVICE_WORDS.has(tk)) {
                    if (haystackWords.includes(tk)) {
                        score += tk.length >= 4 ? 8 : 5;
                    } else if (haystack.includes(tk)) {
                        score += 4;
                    } else if (tk.length >= 2 && tk.length <= 3) {
                        // Tangani salah dengar huruf model singkat seperti "lg" vs "lq" / "lv"
                        const fuzzyShort = haystackWords.some(
                            (w) => w.length === tk.length && levenshtein(w, tk) <= 1
                        );
                        if (fuzzyShort) score += 3;
                    }
                } else {
                    if (haystackWords.includes(tk)) {
                        score += 3;
                    } else if (haystack.includes(tk)) {
                        score += 2;
                    }
                }
            }

            return { asset: a, locName, holderName, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30);

    const scoredProfiles = profiles
        .map((p) => {
            const fullName = normalizeText(p.full_name);
            const username = normalizeText(p.username);
            const nameWords = fullName.split(" ").filter(Boolean);
            let score = 0;
            for (const tk of tokens) {
                if (nameWords.includes(tk)) {
                    score += 10;
                } else if (fullName.includes(tk) || username.includes(tk)) {
                    score += tk.length >= 4 ? 5 : 2;
                } else if (tk.length >= 4) {
                    const fuzzy = nameWords.some(
                        (w) => Math.abs(w.length - tk.length) <= 1 && levenshtein(w, tk) <= 1
                    );
                    if (fuzzy) score += 3;
                }
            }
            return { profile: p, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30);

    const scoredLocations = locations
        .map((l) => {
            const normName = normalizeText(l.name);
            let score = 0;
            if (normName && normTranscript.includes(normName)) score += 15;
            for (const tk of tokens) {
                if (normName.includes(tk)) score += 4;
            }
            return { location: l, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 15);

    return {
        exactCodeMatch,
        candidateAssets: scoredAssets,
        candidateProfiles:
            scoredProfiles.length > 0
                ? scoredProfiles
                : profiles.slice(0, 20).map((p) => ({ profile: p, score: 0 })),
        candidateLocations:
            scoredLocations.length > 0
                ? scoredLocations
                : locations.slice(0, 20).map((l) => ({ location: l, score: 0 })),
    };
}

function sanitizeCategory(
    raw: string | undefined,
    transcript: string,
    allowedSlugs?: string[]
): TicketCategory {
    const val = (raw || "").toLowerCase().trim();
    if (allowedSlugs && allowedSlugs.length > 0) {
        if (allowedSlugs.includes(val)) return val;
    } else if (VALID_CATEGORIES.includes(val as (typeof VALID_CATEGORIES)[number])) {
        return val;
    }
    const q = transcript.toLowerCase();
    if (allowedSlugs && allowedSlugs.length > 0 && !allowedSlugs.includes("hardware")) {
        if (/(listrik|lampu|saklar|stop kontak|panel|mcb|genset|kabel listrik)/.test(q) && allowedSlugs.includes("listrik")) {
            return "listrik";
        }
        if (/(\bac\b|pendingin|hvac|suhu|chiller|exhaust|kipas)/.test(q) && allowedSlugs.includes("hvac")) {
            return "hvac";
        }
        if (/(air|pipa|kran|bocor|toilet|closet|wastafel|saluran|pompa|plumbing)/.test(q) && allowedSlugs.includes("plumbing")) {
            return "plumbing";
        }
        if (/(gas medis|oksigen|o2|vacuum|suction)/.test(q) && allowedSlugs.includes("gas_medis")) {
            return "gas_medis";
        }
        if (/(pintu|jendela|atap|plafon|keramik|tembok|cat|meja|kursi|sipil)/.test(q) && allowedSlugs.includes("sipil")) {
            return "sipil";
        }
        return allowedSlugs[0];
    }
    if (
        /(printer|pita|tinta|toner|paper jam|ngeprit|ngeprint|\bprint\b|cetak|laptop|komputer|\bpc\b|monitor|layar|keyboard|mouse|scanner|ups|fingerprint|hardware)/.test(
            q
        )
    ) {
        return "hardware";
    }
    if (/(wifi|internet|jaringan|\blan\b|router|switch|kabel|network|putus|lemot|lambat)/.test(q)) {
        return "network";
    }
    if (/(backup|restore|database|export|impor|ekspor|data hilang|korup)/.test(q)) {
        return "data";
    }
    return "software";
}

function sanitizePriority(raw: string | undefined, transcript: string): TicketPriority {
    const val = (raw || "").toLowerCase().trim();
    if (VALID_PRIORITIES.includes(val as TicketPriority)) {
        return val as TicketPriority;
    }
    const q = transcript.toLowerCase();
    if (/(urgent|darurat|kritis|lumpuh|mati total|sekarang juga)/.test(q)) return "urgent";
    if (/(segera|secepatnya|hari ini|penting|cepat|prioritas tinggi)/.test(q)) return "high";
    if (/(tidak buru-buru|kapan sempat|nanti|minor|santai)/.test(q)) return "low";
    return "medium";
}

function buildFallbackTitle(transcript: string): string {
    let cleaned = transcript
        .trim()
        .replace(
            /^(ada\s+)?(laporan|kendala|keluhan|pengaduan|permintaan)\s+(dari\s+[\w.'\-\s]{2,40}?\s+)?(bahwa|kalau|tentang)?\s*/i,
            ""
        )
        .replace(/^(tolong\s+)?(buatkan|bikin)\s+tiket\s+(untuk\s+)?/i, "")
        .replace(
            /\s*,?\s*(mohon|tolong|minta tolong)\s+(segera\s+)?(diperbaiki|ditangani|dibantu|dicek|perbaiki)(\s+(secepatnya|segera|hari ini|urgent|darurat))?[.!]*$/i,
            ""
        )
        .replace(/\s+/g, " ")
        .trim();

    if (!cleaned || cleaned.length < 5) {
        cleaned = transcript.trim();
    }

    const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    return capitalized.length > 75 ? capitalized.slice(0, 72).trimEnd() + "..." : capitalized;
}

function parseJsonFromLLM(rawText: string): Partial<AIExtractionResult> | null {
    if (!rawText) return null;
    try {
        // Buang tag <think>...</think> jika model reasoning memunculkannya
        const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
        const jsonMatch = withoutThink.match(/\{[\s\S]*\}/);
        if (!jsonMatch) return null;
        return JSON.parse(jsonMatch[0]) as Partial<AIExtractionResult>;
    } catch (err) {
        console.warn("Failed to parse LLM JSON output:", err, rawText);
        return null;
    }
}

async function extractTicketWithAI(params: {
    transcript: string;
    profiles: ProfileRow[];
    locations: LocationRow[];
    assets: AssetRow[];
    unitScope: UnitScope;
    categories: Array<{ slug: string; name: string }>;
}): Promise<AIExtractionResult> {
    const { transcript, profiles, locations, assets, unitScope, categories } = params;
    const { exactCodeMatch, candidateAssets, candidateProfiles, candidateLocations } =
        selectCandidateContext(transcript, profiles, locations, assets);

    const allowedCategorySlugs = categories.map((c) => c.slug);
    const categoryRulesText =
        categories.length > 0
            ? categories.map((c) => `- "${c.slug}": ${c.name}`).join("\n")
            : `- "hardware": perangkat fisik (printer, PC/laptop, monitor, scanner, UPS, fingerprint)
- "software": aplikasi error/hang, SIMRS, SEP, Windows, Office, login
- "network": WiFi putus, internet lambat/mati, LAN, router, switch
- "data": backup, restore, database, ekspor/impor data`;

    const assetsListText =
        candidateAssets.length > 0
            ? candidateAssets
                .map(
                    ({ asset, locName, holderName }) =>
                        `- id="${asset.id}" | kode="${asset.asset_code}" | nama="${asset.name}" | lokasi="${locName || "-"}" | pemegang="${holderName || "-"}"`
                )
                .join("\n")
            : "(Tidak ada kandidat aset yang cocok)";

    const profilesListText = candidateProfiles
        .map(
            ({ profile }) =>
                `- id="${profile.id}" | nama="${profile.full_name || profile.username}"`
        )
        .join("\n");

    const locationsListText = candidateLocations
        .map(({ location }) => `- id="${location.id}" | nama="${location.name}"`)
        .join("\n");

    const systemPrompt = `Anda adalah Asisten AI IT Helpdesk Rumah Sakit (SI-Mantap).
Tugas Anda mengubah transkrip suara laporan kendala menjadi 1 objek JSON valid untuk langsung membuat tiket Helpdesk.

KOREKSI TRANSKRIP SUARA:
- Transkrip suara kadang salah dengar huruf/istilah teknis (contoh: "LG-310" atau "LV-310" padahal di KANDIDAT ASET tertulis "LQ-310", atau "sim rs" -> "SIMRS", "epson" -> "Epson").
- Jika pada KANDIDAT ASET atau KANDIDAT LOKASI/PEGAWAI ada nama resmi yang jelas dimaksudkan oleh pelapor, perbaiki penulisan pada "corrected_transcript", "title", dan "description".

ATURAN KATEGORI (pilih TEPAT SATU slug di bawah):
${categoryRulesText}

ATURAN PRIORITAS SLA (pilih TEPAT SATU):
- "urgent" (<= 4 jam): layanan pasien/operasional lumpuh total, server/SIMRS down, atau disebut darurat/urgent/sekarang juga.
- "high" (<= 8 jam): menghambat kerja unit secara signifikan, atau disebut segera/hari ini/penting/cepat.
- "medium" (<= 24 jam): default untuk kendala rutin/normal (mis. pita/tinta habis, permintaan pasang aplikasi).
- "low" (<= 48 jam): permintaan minor / tidak mendesak ("kapan sempat", "tidak buru-buru").

ATURAN PENCOCOKAN DATABASE (JANGAN MENGARANG UUID!):
- Gunakan HANYA id yang ada di daftar kandidat di bawah, atau null jika tidak yakin / tidak disebutkan.
- Untuk "requester_id" dan "requester_name":
  * Jika di ucapan disebut nama pelapor / pemohon (mis. "dari Ricky Prasetya", "pelapor Bu Vina"), isi "requester_name" dengan nama yang disebut dan pilih "requester_id" yang paling cocok dari KANDIDAT PEGAWAI.
  * Jika tidak disebut, set keduanya null.
- Untuk "location_id": pilih id dari KANDIDAT LOKASI yang paling cocok dengan lokasi yang disebut (mis. "admission IGD" -> IGD / Admission).
- Untuk "asset_id":
  * Isi HANYA jika ada kecocokan jelas (kode aset cocok, atau kombinasi perangkat + lokasi/pemegang menunjuk 1 aset di KANDIDAT ASET).
  * Jika di lokasi tersebut ada beberapa aset sejenis yang ambigu, set null namun tetap isi "location_id".

KANDIDAT LOKASI:
${locationsListText}

KANDIDAT PEGAWAI / PELAPOR:
${profilesListText}

KANDIDAT ASET AKTIF:
${assetsListText}

BALAS HANYA DENGAN JSON VALID TANPA TEKS TAMBAHAN:
{
  "corrected_transcript": "Transkrip yang sudah diperbaiki istilah teknis/modelnya jika ada salah dengar",
  "title": "Judul kendala ringkas tanpa nama pelapor (contoh: 'Pita Printer Epson LQ-310 Habis di Admission IGD', maks 75 karakter)",
  "description": "Deskripsi kendala yang rapi, jelas, mencakup lokasi/perangkat/keluhan",
  "category": "hardware",
  "priority": "medium",
  "requester_id": null,
  "requester_name": null,
  "location_id": null,
  "asset_id": null,
  "reasoning": "Alasan singkat pemilihan kategori, prioritas, pelapor, dan aset"
}`;

    const groqKey = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY;
    const geminiKey = process.env.GOOGLE_GEMINI_API_KEY;

    let parsed: Partial<AIExtractionResult> | null = null;

    if (groqKey) {
        const modelsToTry = Array.from(
            new Set([
                process.env.GROQ_MODEL || "openai/gpt-oss-20b",
                "llama-3.3-70b-versatile",
                "openai/gpt-oss-120b",
                "qwen/qwen3.6-27b",
                "llama-3.1-8b-instant",
            ])
        );

        for (const model of modelsToTry) {
            try {
                const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${groqKey}`,
                    },
                    body: JSON.stringify({
                        model,
                        messages: [
                            { role: "system", content: systemPrompt },
                            { role: "user", content: `Transkrip suara pelapor:\n"${transcript}"` },
                        ],
                        temperature: 0.1,
                        max_tokens: 2048,
                    }),
                });

                if (res.ok) {
                    const data = (await res.json()) as {
                        choices?: Array<{ message?: { content?: string } }>;
                    };
                    const content = data.choices?.[0]?.message?.content || "";
                    const candidateParsed = parseJsonFromLLM(content);
                    if (
                        candidateParsed &&
                        (candidateParsed.title ||
                            candidateParsed.description ||
                            candidateParsed.asset_id ||
                            candidateParsed.location_id)
                    ) {
                        parsed = candidateParsed;
                        break;
                    }
                    console.warn(`Groq model ${model} returned non-JSON or empty extraction:`, content);
                } else {
                    const errBody = await res.text();
                    console.warn(`Groq model ${model} HTTP ${res.status}:`, errBody);
                }
            } catch (err) {
                console.warn(`Voice ticket extraction failed on Groq model ${model}:`, err);
            }
        }
    }

    if (!parsed && geminiKey) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contents: [
                            {
                                parts: [
                                    {
                                        text: `${systemPrompt}\n\nTranskrip suara pelapor:\n"${transcript}"`,
                                    },
                                ],
                            },
                        ],
                        generationConfig: {
                            temperature: 0.1,
                            maxOutputTokens: 800,
                            responseMimeType: "application/json",
                        },
                    }),
                }
            );
            if (res.ok) {
                const data = (await res.json()) as {
                    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                };
                const content = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
                parsed = parseJsonFromLLM(content);
            }
        } catch (err) {
            console.warn("Gemini fallback extraction failed:", err);
        }
    }

    const validProfileIds = new Set(profiles.map((p) => p.id));
    const validLocationIds = new Set(locations.map((l) => l.id));
    const validAssetIds = new Set(assets.map((a) => a.id));

    const correctedTranscript = (parsed?.corrected_transcript || "").trim() || transcript;

    // 1. Resolve Pelapor (AI id -> fuzzy match by requester_name -> scan langsung dari transkrip)
    let finalRequesterId =
        parsed?.requester_id && validProfileIds.has(parsed.requester_id)
            ? parsed.requester_id
            : null;

    if (!finalRequesterId) {
        const matchedProfile = findBestProfileMatch(
            parsed?.requester_name,
            correctedTranscript,
            profiles
        );
        if (matchedProfile) {
            finalRequesterId = matchedProfile.id;
        }
    }

    // 2. Resolve Lokasi (AI id -> fallback scan transkrip terhadap daftar locations)
    let finalLocationId =
        parsed?.location_id && validLocationIds.has(parsed.location_id)
            ? parsed.location_id
            : null;

    if (!finalLocationId) {
        const matchedLoc = findBestLocationMatch(correctedTranscript, locations);
        if (matchedLoc) {
            finalLocationId = matchedLoc.id;
        }
    }

    // 3. Resolve Aset (AI id -> exact code -> single strong candidate match)
    let finalAssetId =
        parsed?.asset_id && validAssetIds.has(parsed.asset_id) ? parsed.asset_id : null;

    if (!finalAssetId && exactCodeMatch) {
        finalAssetId = exactCodeMatch.id;
    }

    if (!finalAssetId && candidateAssets.length > 0) {
        // Jika ada 1 aset dengan skor menonjol (mis. kode model/seri cocok, atau perangkat + lokasi unik)
        const top = candidateAssets[0];
        const second = candidateAssets[1];
        if (top.score >= 12 && (!second || top.score >= second.score + 4)) {
            finalAssetId = top.asset.id;
        }
    }

    if (!finalLocationId && finalAssetId) {
        const matchedAsset = assets.find((a) => a.id === finalAssetId);
        if (matchedAsset?.location_id && validLocationIds.has(matchedAsset.location_id)) {
            finalLocationId = matchedAsset.location_id;
        }
    }

    const cleanTitle =
        (parsed?.title || "").trim() || buildFallbackTitle(correctedTranscript);
    const cleanDescription = (parsed?.description || "").trim() || correctedTranscript;

    const spokenRequesterNote =
        !finalRequesterId && parsed?.requester_name
            ? `\nPelapor disebut: ${parsed.requester_name}`
            : "";

    return {
        corrected_transcript: correctedTranscript,
        title: cleanTitle.slice(0, 120),
        description: `${cleanDescription}${spokenRequesterNote}\n\n[Dibuat otomatis via Voice AI — Transkrip: "${correctedTranscript}"]`,
        category: sanitizeCategory(parsed?.category, correctedTranscript, allowedCategorySlugs),
        priority: sanitizePriority(parsed?.priority, correctedTranscript),
        requester_id: finalRequesterId,
        requester_name: parsed?.requester_name || null,
        location_id: finalLocationId,
        asset_id: finalAssetId,
        reasoning: parsed?.reasoning,
    };
}

export async function POST(request: NextRequest) {
    try {
        const supabase = await createClient();
        const {
            data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Sesi berakhir. Silakan login terlebih dahulu.",
                },
                { status: 401 }
            );
        }

        const { unitScope } = await getServerUnitScope();

        // Ambil data kandidat aktif sesuai unit_scope agar memperkaya prompt Whisper & pencocokan AI
        const adminSupabase = createAdminClient();
        const [profilesRes, locationsRes, assetsRes, categoriesRes] = await Promise.all([
            adminSupabase
                .from("profiles")
                .select("id, full_name, username")
                .neq("is_active", false),
            adminSupabase.from("locations").select("id, name"),
            adminSupabase
                .from("assets")
                .select("id, asset_code, name, serial_number, location, location_id, assigned_to, status")
                .eq("unit_scope", unitScope)
                .not("status", "in", "(damage,disposed)"),
            adminSupabase
                .from("ticket_categories")
                .select("slug, name")
                .eq("unit_scope", unitScope)
                .eq("is_active", true)
                .order("sort_order", { ascending: true }),
        ]);

        if (profilesRes.error) console.error("Voice ticket profiles query error:", profilesRes.error);
        if (locationsRes.error) console.error("Voice ticket locations query error:", locationsRes.error);
        if (assetsRes.error) console.error("Voice ticket assets query error:", assetsRes.error);

        const profiles = (profilesRes.data || []) as ProfileRow[];
        const locations = (locationsRes.data || []) as LocationRow[];
        const assets = (assetsRes.data || []) as AssetRow[];
        const unitCategories = (categoriesRes.data || []) as Array<{ slug: string; name: string }>;

        const contentType = request.headers.get("content-type") || "";
        let transcript = "";

        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            const audio = formData.get("audio") as File | null;
            const manualText = ((formData.get("text") as string) || "").trim();

            if (audio && audio.size > 0) {
                if (audio.size > 4 * 1024 * 1024) {
                    return NextResponse.json(
                        {
                            success: false,
                            error: "Ukuran rekaman terlalu besar (maks. 4 MB). Mohon persingkat rekaman.",
                        },
                        { status: 400 }
                    );
                }
                const whisperPrompt = buildWhisperPrompt(locations, assets);
                transcript = await transcribeWithGroqWhisper(audio, whisperPrompt);
            } else if (manualText) {
                transcript = manualText;
            }
        } else {
            const body = (await request.json()) as { text?: string };
            transcript = (body.text || "").trim();
        }

        if (!transcript || transcript.length < 5) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Suara tidak terdengar jelas atau terlalu singkat. Mohon ulangi rekaman.",
                },
                { status: 400 }
            );
        }

        const extracted = await extractTicketWithAI({
            transcript,
            profiles,
            locations,
            assets,
            unitScope,
            categories: unitCategories,
        });

        const matchedAsset = extracted.asset_id
            ? assets.find((a) => a.id === extracted.asset_id) || null
            : null;
        const resolvedLocationId =
            extracted.location_id || matchedAsset?.location_id || undefined;

        const createResult = await createTicket({
            title: extracted.title,
            description: extracted.description,
            category: extracted.category,
            priority: extracted.priority,
            location_id: resolvedLocationId,
            asset_id: extracted.asset_id || undefined,
            requester_id: extracted.requester_id || undefined,
            unit_scope: unitScope,
        });

        if (!createResult.success || !createResult.id) {
            return NextResponse.json(
                {
                    success: false,
                    error: createResult.error || "Gagal menyimpan tiket otomatis.",
                },
                { status: 500 }
            );
        }

        const { data: createdTicket } = await adminSupabase
            .from("tickets")
            .select(
                `
                id,
                title,
                category,
                priority,
                status,
                assignee:profiles!tickets_assigned_to_fkey(full_name),
                requester:profiles!tickets_requester_id_fkey(full_name),
                creator:profiles!tickets_created_by_fkey(full_name),
                location:locations(name),
                asset:assets(name, asset_code)
            `
            )
            .eq("id", createResult.id)
            .single();

        const pickName = (rel: unknown): string | null => {
            if (!rel) return null;
            if (Array.isArray(rel)) {
                const first = rel[0] as { full_name?: string; name?: string } | undefined;
                return first?.full_name || first?.name || null;
            }
            const obj = rel as { full_name?: string; name?: string };
            return obj.full_name || obj.name || null;
        };

        const assetObj = createdTicket?.asset
            ? Array.isArray(createdTicket.asset)
                ? createdTicket.asset[0]
                : createdTicket.asset
            : null;

        return NextResponse.json({
            success: true,
            transcript: extracted.corrected_transcript || transcript,
            reasoning: extracted.reasoning || null,
            ticket: {
                id: createResult.id,
                title: createdTicket?.title || extracted.title,
                category: createdTicket?.category || extracted.category,
                priority: createdTicket?.priority || extracted.priority,
                status: createdTicket?.status || "open",
                assigneeName: pickName(createdTicket?.assignee),
                requesterName:
                    pickName(createdTicket?.requester) ||
                    extracted.requester_name ||
                    pickName(createdTicket?.creator),
                locationName: pickName(createdTicket?.location),
                assetLabel: assetObj
                    ? `${(assetObj as { name: string }).name} (${(assetObj as { asset_code: string }).asset_code})`
                    : null,
            },
        });
    } catch (error) {
        console.error("Voice Ticket API Error:", error);
        return NextResponse.json(
            {
                success: false,
                error:
                    error instanceof Error
                        ? error.message
                        : "Terjadi kesalahan saat memproses tiket suara.",
            },
            { status: 500 }
        );
    }
}
