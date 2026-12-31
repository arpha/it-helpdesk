import { createAdminClient } from "@/lib/supabase/admin";
import type { UnitScope } from "@/lib/unit-scope";

export interface MatchedSparepart {
    item_id: string;
    name: string;
    unit: string;
    quantity: number;
    stockQuantity: number;
    lowStockWarning: boolean;
}

export interface SparepartResolutionResult {
    matchedParts: MatchedSparepart[];
    unmatchedNames: string[];
}

interface AtkItemRow {
    id: string;
    name: string;
    unit: string | null;
    stock_quantity: number | null;
}

const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY || "";
const AI_MODELS = [
    process.env.GROQ_MODEL || "llama-3.1-8b-instant",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
];

/**
 * Extracts sparepart/material usage from WhatsApp completion notes using Groq AI
 * and matches them against active `atk_items` for the ticket's `unit_scope`.
 */
export async function resolveSparepartsFromTextWithAI({
    notesText,
    unitScope,
}: {
    notesText: string;
    unitScope: UnitScope;
}): Promise<SparepartResolutionResult> {
    const cleanNotes = notesText.trim();
    if (!cleanNotes || !GROQ_API_KEY) {
        return { matchedParts: [], unmatchedNames: [] };
    }

    try {
        const supabase = createAdminClient();
        const { data: items, error } = await supabase
            .from("atk_items")
            .select("id, name, unit, stock_quantity")
            .eq("unit_scope", unitScope)
            .eq("is_active", true)
            .order("name", { ascending: true });

        if (error || !items || items.length === 0) {
            return { matchedParts: [], unmatchedNames: [] };
        }

        const catalog = (items as AtkItemRow[]).map((i) => ({
            id: i.id,
            name: i.name,
            unit: i.unit || "pcs",
        }));

        const prompt = `Kamu adalah asisten pencatatan pemakaian sparepart/material rumah sakit.
Dari catatan penyelesaian teknisi di bawah, ekstrak SEMUA barang/sparepart/material yang dipakai beserta jumlahnya, lalu cocokkan dengan daftar barang gudang (JSON).
Aturan:
- Jika catatan TIDAK menyebutkan pemakaian barang/sparepart sama sekali (hanya perbaikan/pengecekan/setting/pembersihan), kembalikan array kosong.
- Cocokkan nama barang dengan toleransi singkatan atau salah ketik (misal: "rj45" -> "Konektor RJ45", "mcb 16a" -> "MCB 16A", "utp" -> "Kabel UTP").
- Jika jumlah tidak disebut secara eksplisit untuk suatu barang, gunakan 1. Jumlah harus bilangan bulat positif.
- Jika teknisi menyebut suatu barang yang jelas dipakai tapi TIDAK ada padanannya di daftar barang gudang, masukkan namanya ke "unmatched".

Catatan Teknisi: "${cleanNotes}"

Daftar Barang Gudang (${unitScope.toUpperCase()}):
${JSON.stringify(catalog)}

Balas HANYA JSON valid tanpa markdown dengan format:
{"matched":[{"item_id":"<id>","quantity":1}],"unmatched":["<nama barang tidak ditemukan>"]}`;

        for (const model of AI_MODELS) {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5500);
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
                        max_tokens: 300,
                    }),
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);

                if (!res.ok) continue;
                const data = await res.json();
                const content: string = data.choices?.[0]?.message?.content || "";
                const jsonMatch = content.match(/\{[\s\S]*\}/);
                if (!jsonMatch) continue;

                const parsed = JSON.parse(jsonMatch[0]) as {
                    matched?: { item_id?: string; quantity?: number }[];
                    unmatched?: string[];
                };

                const itemMap = new Map((items as AtkItemRow[]).map((i) => [i.id, i]));
                const aggregated = new Map<string, number>();

                for (const entry of parsed.matched || []) {
                    if (!entry.item_id || !itemMap.has(entry.item_id)) continue;
                    const qty = Math.max(1, Math.round(Number(entry.quantity) || 1));
                    aggregated.set(entry.item_id, (aggregated.get(entry.item_id) || 0) + qty);
                }

                const matchedParts: MatchedSparepart[] = [];
                for (const [itemId, qty] of aggregated.entries()) {
                    const row = itemMap.get(itemId)!;
                    const stockQty = typeof row.stock_quantity === "number" ? row.stock_quantity : 0;
                    matchedParts.push({
                        item_id: row.id,
                        name: row.name,
                        unit: row.unit || "pcs",
                        quantity: qty,
                        stockQuantity: stockQty,
                        lowStockWarning: stockQty < qty,
                    });
                }

                const unmatchedNames = Array.isArray(parsed.unmatched)
                    ? parsed.unmatched.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
                    : [];

                return { matchedParts, unmatchedNames };
            } catch {
                clearTimeout(timeoutId);
                continue;
            }
        }

        return { matchedParts: [], unmatchedNames: [] };
    } catch (err) {
        console.warn("resolveSparepartsFromTextWithAI error:", err);
        return { matchedParts: [], unmatchedNames: [] };
    }
}
