import { createAdminClient } from "@/lib/supabase/admin";

export interface ResolvedLocation {
    id: string;
    name: string;
    source: "exact" | "fuzzy" | "ai";
}

interface LocationRow {
    id: string;
    name: string;
    description: string | null;
}

const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY || "";
const AI_MODELS = [
    process.env.GROQ_MODEL || "llama-3.1-8b-instant",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
];

function normalizeStr(s: string): string {
    return s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function tryFastMatch(rawQuery: string, locations: LocationRow[]): ResolvedLocation | null {
    const q = normalizeStr(rawQuery);
    if (!q || q === "-") return null;

    // 1. Exact normalized name match
    for (const loc of locations) {
        if (normalizeStr(loc.name) === q) {
            return { id: loc.id, name: loc.name, source: "exact" };
        }
    }

    // 2. Clear containment match (only if query is >= 3 chars and matches a single location uniquely)
    if (q.length >= 3) {
        const matches = locations.filter((loc) => {
            const locNorm = normalizeStr(loc.name);
            return locNorm.includes(q) || q.includes(locNorm);
        });
        if (matches.length === 1) {
            return { id: matches[0].id, name: matches[0].name, source: "fuzzy" };
        }
    }

    return null;
}

async function matchWithGroqAI(
    unitText: string,
    messageText: string,
    locations: LocationRow[]
): Promise<ResolvedLocation | null> {
    if (!GROQ_API_KEY || locations.length === 0) return null;

    const locationCatalog = locations.map((l) => ({
        id: l.id,
        name: l.name,
        ...(l.description ? { desc: l.description } : {}),
    }));

    const prompt = `Kamu adalah asisten pencocokan lokasi ruangan rumah sakit.
Tugasmu: cocokkan teks lokasi/aduan WhatsApp berikut ke salah satu lokasi paling tepat dari daftar lokasi database di bawah.
Perhatikan singkatan umum rumah sakit di Indonesia (misal: IGD, ICU, NICU, PICU, OK/IBS = kamar operasi, VK = ruang bersalin/kebidanan, Poli = poliklinik, Ranap = rawat inap, Rajal = rawat jalan, Lab = laboratorium, Rad = radiologi, CSSD, Farmasi/Apotek, Laundry, Gizi, IPSRS, SIMRS, dll.) serta salah ketik atau variasi penulisan.

Teks Unit dari WA: "${unitText || "-"}"
Teks Aduan/Kendala: "${messageText}"

Daftar Lokasi Database (JSON):
${JSON.stringify(locationCatalog)}

Balas HANYA JSON valid tanpa markdown dengan format:
{"location_id": "<id dari daftar atau null jika benar-benar tidak ada yang cocok>"}`;

    for (const model of AI_MODELS) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        try {
            const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${GROQ_API_KEY}`,
                },
                body: JSON.stringify({
                    model,
                    messages: [{ role: "user", content: prompt }],
                    temperature: 0.1,
                    max_tokens: 150,
                }),
                signal: controller.signal,
            });
            clearTimeout(timeoutId);

            if (!res.ok) continue;
            const data = await res.json();
            const content: string = data.choices?.[0]?.message?.content || "";
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) continue;

            const parsed = JSON.parse(jsonMatch[0]) as { location_id?: string | null };
            if (!parsed.location_id) return null;

            const found = locations.find((l) => l.id === parsed.location_id);
            if (found) {
                return { id: found.id, name: found.name, source: "ai" };
            }
            return null;
        } catch {
            clearTimeout(timeoutId);
            continue;
        }
    }

    return null;
}

/**
 * Resolves a location from the `locations` table given raw unit text and/or complaint text.
 * Uses exact/fuzzy matching first, then AI translation for unclear/abbreviated/implicit locations.
 */
export async function resolveLocationFromTextWithAI({
    unitText,
    messageText,
}: {
    unitText?: string | null;
    messageText?: string | null;
}): Promise<ResolvedLocation | null> {
    try {
        const supabase = createAdminClient();
        const { data: locations, error } = await supabase
            .from("locations")
            .select("id, name, description")
            .order("name", { ascending: true });

        if (error || !locations || locations.length === 0) {
            return null;
        }

        const cleanUnit = (unitText || "").trim();
        const cleanMsg = (messageText || "").trim();

        // 1. Fast exact/fuzzy match on explicit unit text
        const fast = tryFastMatch(cleanUnit, locations);
        if (fast) return fast;

        // 2. AI semantic match using both unitText and messageText
        if (cleanUnit && cleanUnit !== "-" || cleanMsg) {
            const aiMatch = await matchWithGroqAI(cleanUnit, cleanMsg, locations);
            if (aiMatch) return aiMatch;
        }

        return null;
    } catch (err) {
        console.warn("resolveLocationFromTextWithAI error:", err);
        return null;
    }
}
