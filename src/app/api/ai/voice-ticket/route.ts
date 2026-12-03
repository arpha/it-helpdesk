import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTicket } from "@/app/(dashboard)/tickets/actions";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = ["hardware", "software", "data", "network"] as const;
const VALID_PRIORITIES = ["low", "medium", "high", "urgent"] as const;

type TicketCategory = (typeof VALID_CATEGORIES)[number];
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
    location_id: string | null;
    assigned_to: string | null;
    status: string;
}

interface AIExtractionResult {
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

function findBestProfileMatch(
    hint: string | null | undefined,
    transcript: string,
    profiles: ProfileRow[]
): ProfileRow | null {
    const cleanHint = stripHonorifics(hint || "");
    const searchTokens = cleanHint
        ? cleanHint.split(" ").filter((t) => t.length >= 2)
        : tokenize(transcript);

    if (searchTokens.length === 0) return null;

    const scored = profiles
        .map((p) => {
            const fullName = normalizeText(p.full_name);
            const username = normalizeText(p.username);
            const nameWords = fullName.split(" ").filter(Boolean);

            let score = 0;

            if (cleanHint && fullName === cleanHint) score += 100;
            if (cleanHint && fullName.includes(cleanHint) && cleanHint.length >= 4) score += 50;

            for (const tk of searchTokens) {
                if (nameWords.includes(tk)) {
                    score += 12;
                } else if (fullName.includes(tk) || username.includes(tk)) {
                    score += tk.length >= 4 ? 7 : 3;
                } else if (tk.length >= 4) {
                    const hasFuzzy = nameWords.some(
                        (w) => Math.abs(w.length - tk.length) <= 1 && levenshtein(w, tk) <= 1
                    );
                    if (hasFuzzy) score += 5;
                }
            }

            return { profile: p, score };
        })
        .filter((x) => x.score >= 5)
        .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;
    if (scored.length === 1) return scored[0].profile;
    // Pilih jika pemenang teratas jauh lebih tinggi atau cocok berdasarkan hint eksplisit
    if (scored[0].score > scored[1].score || cleanHint) {
        return scored[0].profile;
    }
    return null;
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
    ]);
    return normalizeText(text)
        .split(" ")
        .filter((t) => t.length >= 2 && !stopWords.has(t));
}

async function transcribeWithGroqWhisper(audioFile: File): Promise<string> {
    const apiKey = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY;
    if (!apiKey) {
        throw new Error("GROQ_API_KEY belum dikonfigurasi untuk transkripsi suara.");
    }

    const whisperForm = new FormData();
    whisperForm.append("file", audioFile, audioFile.name || "voice-ticket.webm");
    whisperForm.append("model", "whisper-large-v3-turbo");
    whisperForm.append("language", "id");
    whisperForm.append("response_format", "json");
    whisperForm.append(
        "prompt",
        "Laporan kendala IT rumah sakit: SIMRS, SEP, BPJS, printer Epson, tinta, toner, paper jam, jaringan WiFi, LAN, PC, komputer, laptop, UPS, fingerprint, IGD, Farmasi, Poliklinik, Laboratorium, Radiologi, kode aset AST."
    );

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
        },
        body: whisperForm,
    });

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gagal transkripsi suara (Whisper ${res.status}): ${errText}`);
    }

    const data = (await res.json()) as { text?: string };
    return (data.text || "").trim();
}

function selectCandidateContext(
    transcript: string,
    profiles: ProfileRow[],
    locations: LocationRow[],
    assets: AssetRow[]
) {
    const normTranscript = normalizeText(transcript);
    const tokens = tokenize(transcript);
    const locationMap = new Map(locations.map((l) => [l.id, l.name]));
    const profileMap = new Map(
        profiles.map((p) => [p.id, p.full_name || p.username || ""])
    );

    // 1. Exact asset code check (e.g., AST-2026-0291)
    const exactCodeMatch = assets.find((a) =>
        normTranscript.includes(normalizeText(a.asset_code))
    );

    // 2. Score assets against transcript tokens
    const scoredAssets = assets
        .map((a) => {
            const locName = a.location_id ? locationMap.get(a.location_id) || "" : "";
            const holderName = a.assigned_to ? profileMap.get(a.assigned_to) || "" : "";
            const haystack = normalizeText(
                `${a.asset_code} ${a.name} ${locName} ${holderName}`
            );

            let score = 0;
            if (exactCodeMatch && exactCodeMatch.id === a.id) score += 100;
            for (const tk of tokens) {
                if (haystack.includes(tk)) {
                    score += tk.length >= 4 ? 3 : 2;
                }
            }

            return {
                asset: a,
                locName,
                holderName,
                score,
            };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30);

    // 3. Score profiles against transcript (support fuzzy match for minor Whisper typos)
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

    // 4. Score locations against transcript
    const scoredLocations = locations
        .map((l) => {
            const normName = normalizeText(l.name);
            let score = 0;
            if (normName && normTranscript.includes(normName)) score += 10;
            for (const tk of tokens) {
                if (normName.includes(tk)) score += 3;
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
            scoredProfiles.length > 0 ? scoredProfiles : profiles.slice(0, 15).map((p) => ({ profile: p, score: 0 })),
        candidateLocations:
            scoredLocations.length > 0 ? scoredLocations : locations.slice(0, 20).map((l) => ({ location: l, score: 0 })),
    };
}

function sanitizeCategory(raw: string | undefined, transcript: string): TicketCategory {
    const val = (raw || "").toLowerCase().trim();
    if (VALID_CATEGORIES.includes(val as TicketCategory)) {
        return val as TicketCategory;
    }
    const q = transcript.toLowerCase();
    if (
        /(printer|tinta|toner|paper jam|laptop|komputer|\bpc\b|monitor|layar|keyboard|mouse|scanner|ups|fingerprint|hardware)/.test(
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
    if (/(segera|hari ini|penting|cepat|prioritas tinggi)/.test(q)) return "high";
    if (/(tidak buru-buru|kapan sempat|nanti|minor|santai)/.test(q)) return "low";
    return "medium";
}

async function extractTicketWithAI(params: {
    transcript: string;
    profiles: ProfileRow[];
    locations: LocationRow[];
    assets: AssetRow[];
}): Promise<AIExtractionResult> {
    const { transcript, profiles, locations, assets } = params;
    const { exactCodeMatch, candidateAssets, candidateProfiles, candidateLocations } =
        selectCandidateContext(transcript, profiles, locations, assets);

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
Tugas Anda mengubah transkrip suara laporan kendala menjadi JSON terstruktur untuk langsung membuat tiket Helpdesk.

ATURAN KATEGORI (pilih TEPAT SATU):
- "hardware": perangkat fisik (printer, tinta/toner habis, paper jam, PC/laptop mati, monitor, keyboard, mouse, scanner, UPS, fingerprint).
- "software": aplikasi error/hang, SIMRS, SEP, Windows, Office, login/lupa password, install/update aplikasi.
- "network": WiFi putus, internet lambat/mati, LAN, kabel jaringan, router, switch, IP conflict.
- "data": backup, restore, database, ekspor/impor data, file hilang/korup.

ATURAN PRIORITAS SLA (pilih TEPAT SATU):
- "urgent" (<= 4 jam): layanan pasien/operasional lumpuh total, server/SIMRS down, atau disebut darurat/urgent/sekarang juga.
- "high" (<= 8 jam): menghambat kerja unit secara signifikan, atau disebut segera/hari ini/penting/cepat.
- "medium" (<= 24 jam): default untuk kendala rutin/normal (mis. tinta habis, permintaan pasang aplikasi).
- "low" (<= 48 jam): permintaan minor / tidak mendesak ("kapan sempat", "tidak buru-buru").

ATURAN PENCOCOKAN DATABASE (JANGAN MENGARANG UUID!):
- Gunakan HANYA id yang ada di daftar kandidat di bawah, atau null jika tidak yakin / tidak disebutkan.
- Untuk "asset_id":
  * Isi HANYA jika ada kecocokan jelas (kode aset cocok, atau kombinasi perangkat + lokasi/pemegang menunjuk tepat 1 aset).
  * Jika di satu lokasi ada beberapa aset sejenis yang ambigu atau perangkat tidak ada di daftar, set "asset_id": null (namun tetap isi "location_id" jika lokasi cocok).
- Untuk "requester_id" dan "requester_name":
  * Jika di ucapan disebut nama pelapor / pemohon (mis. "pelapor Bu Vina", "dari Pak Budi", "atas nama Selly"), isi "requester_name" dengan nama yang disebut dan pilih "requester_id" yang paling cocok dari KANDIDAT PEGAWAI.
  * Jika tidak ada nama pelapor yang disebut, set keduanya null.

KANDIDAT LOKASI:
${locationsListText}

KANDIDAT PEGAWAI / PELAPOR:
${profilesListText}

KANDIDAT ASET AKTIF:
${assetsListText}

FORMAT OUTPUT WAJIB JSON VALID SAJA (tanpa markdown):
{
  "title": "Judul singkat padat maks 75 karakter (Bahasa Indonesia baku)",
  "description": "Deskripsi kendala yang rapi, jelas, mencakup lokasi/perangkat/keluhan sesuai transkrip",
  "category": "hardware | software | data | network",
  "priority": "low | medium | high | urgent",
  "requester_id": "uuid atau null",
  "requester_name": "nama pelapor yang disebut di suara atau null",
  "location_id": "uuid atau null",
  "asset_id": "uuid atau null",
  "reasoning": "Alasan singkat pemilihan kategori, prioritas, pelapor, dan aset"
}`;

    const groqKey = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY;
    const geminiKey = process.env.GOOGLE_GEMINI_API_KEY;

    let rawJsonText = "";

    if (groqKey) {
        const modelsToTry = [
            "llama-3.3-70b-versatile",
            process.env.GROQ_MODEL || "openai/gpt-oss-20b",
            "llama-3.1-8b-instant",
        ];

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
                        max_tokens: 700,
                        response_format: { type: "json_object" },
                    }),
                });

                if (res.ok) {
                    const data = (await res.json()) as {
                        choices?: Array<{ message?: { content?: string } }>;
                    };
                    rawJsonText = data.choices?.[0]?.message?.content || "";
                    if (rawJsonText) break;
                }
            } catch (err) {
                console.warn(`Voice ticket extraction failed on Groq model ${model}:`, err);
            }
        }
    }

    if (!rawJsonText && geminiKey) {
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
                            maxOutputTokens: 700,
                            responseMimeType: "application/json",
                        },
                    }),
                }
            );
            if (res.ok) {
                const data = (await res.json()) as {
                    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                };
                rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
            }
        } catch (err) {
            console.warn("Gemini fallback extraction failed:", err);
        }
    }

    let parsed: Partial<AIExtractionResult> = {};
    if (rawJsonText) {
        try {
            const cleaned = rawJsonText
                .replace(/^```json\s*/i, "")
                .replace(/^```\s*/i, "")
                .replace(/\s*```$/i, "")
                .trim();
            parsed = JSON.parse(cleaned) as Partial<AIExtractionResult>;
        } catch (err) {
            console.warn("Failed to parse AI JSON output:", err, rawJsonText);
        }
    }

    const validProfileIds = new Set(profiles.map((p) => p.id));
    const validLocationIds = new Set(locations.map((l) => l.id));
    const validAssetIds = new Set(assets.map((a) => a.id));

    const cleanTitle = (parsed.title || "").trim() || (transcript.length > 75 ? transcript.slice(0, 72) + "..." : transcript);
    const cleanDescription = (parsed.description || "").trim() || transcript;

    let finalRequesterId =
        parsed.requester_id && validProfileIds.has(parsed.requester_id)
            ? parsed.requester_id
            : null;

    // Fallback pencocokan deterministik / fuzzy jika AI menyebut nama pelapor tapi requester_id kosong
    if (!finalRequesterId && parsed.requester_name) {
        const matchedProfile = findBestProfileMatch(parsed.requester_name, transcript, profiles);
        if (matchedProfile) {
            finalRequesterId = matchedProfile.id;
        }
    }

    const finalLocationId =
        parsed.location_id && validLocationIds.has(parsed.location_id)
            ? parsed.location_id
            : null;
    let finalAssetId =
        parsed.asset_id && validAssetIds.has(parsed.asset_id) ? parsed.asset_id : null;

    // Pastikan exact asset_code match diprioritaskan
    if (!finalAssetId && exactCodeMatch) {
        finalAssetId = exactCodeMatch.id;
    }

    const spokenRequesterNote =
        !finalRequesterId && parsed.requester_name
            ? `\nPelapor disebut: ${parsed.requester_name}`
            : "";

    return {
        title: cleanTitle.slice(0, 120),
        description: `${cleanDescription}${spokenRequesterNote}\n\n[Dibuat otomatis via Voice AI — Transkrip: "${transcript}"]`,
        category: sanitizeCategory(parsed.category, transcript),
        priority: sanitizePriority(parsed.priority, transcript),
        requester_id: finalRequesterId,
        requester_name: parsed.requester_name || null,
        location_id: finalLocationId,
        asset_id: finalAssetId,
        reasoning: parsed.reasoning,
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
                transcript = await transcribeWithGroqWhisper(audio);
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

        // Ambil kandidat data aktif dari database secara paralel
        const adminSupabase = createAdminClient();
        const [profilesRes, locationsRes, assetsRes] = await Promise.all([
            adminSupabase
                .from("profiles")
                .select("id, full_name, username")
                .neq("is_active", false),
            adminSupabase.from("locations").select("id, name"),
            adminSupabase
                .from("assets")
                .select("id, asset_code, name, serial_number, location_id, assigned_to, status")
                .not("status", "in", '("damage","disposed")'),
        ]);

        if (profilesRes.error) console.error("Voice ticket profiles query error:", profilesRes.error);
        if (locationsRes.error) console.error("Voice ticket locations query error:", locationsRes.error);
        if (assetsRes.error) console.error("Voice ticket assets query error:", assetsRes.error);

        const profiles = (profilesRes.data || []) as ProfileRow[];
        const locations = (locationsRes.data || []) as LocationRow[];
        const assets = (assetsRes.data || []) as AssetRow[];

        const extracted = await extractTicketWithAI({
            transcript,
            profiles,
            locations,
            assets,
        });

        // Jika aset cocok & lokasi belum terisi, pakai lokasi dari aset tersebut
        const matchedAsset = extracted.asset_id
            ? assets.find((a) => a.id === extracted.asset_id) || null
            : null;
        const resolvedLocationId =
            extracted.location_id || matchedAsset?.location_id || undefined;

        // Langsung buat tiket (otomatis Round Robin di createTicket)
        const createResult = await createTicket({
            title: extracted.title,
            description: extracted.description,
            category: extracted.category,
            priority: extracted.priority,
            location_id: resolvedLocationId,
            asset_id: extracted.asset_id || undefined,
            requester_id: extracted.requester_id || undefined,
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

        // Ambil detail tiket yang baru terbuat (teknisi Round Robin, pelapor, lokasi, aset)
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
            if (Array.isArray(rel)) return (rel[0] as { full_name?: string; name?: string })?.full_name || (rel[0] as { name?: string })?.name || null;
            return (rel as { full_name?: string; name?: string }).full_name || (rel as { name?: string }).name || null;
        };

        const assetObj = createdTicket?.asset
            ? Array.isArray(createdTicket.asset)
                ? createdTicket.asset[0]
                : createdTicket.asset
            : null;

        return NextResponse.json({
            success: true,
            transcript,
            reasoning: extracted.reasoning || null,
            ticket: {
                id: createResult.id,
                title: createdTicket?.title || extracted.title,
                category: createdTicket?.category || extracted.category,
                priority: createdTicket?.priority || extracted.priority,
                status: createdTicket?.status || "open",
                assigneeName: pickName(createdTicket?.assignee),
                requesterName:
                    pickName(createdTicket?.requester) || pickName(createdTicket?.creator),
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
