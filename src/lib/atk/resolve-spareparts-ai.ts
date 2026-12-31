import { createAdminClient } from "@/lib/supabase/admin";
import type { UnitScope } from "@/lib/unit-scope";

export interface MatchedSparepart {
    item_id: string;
    name: string;
    unit: string;
    quantity: number;
    stockQuantity: number;
    price: number;
    unitPriceOverride: number | null;
    lowStockWarning: boolean;
}

export interface UnmatchedSparepart {
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
}

export interface SparepartResolutionResult {
    matchedParts: MatchedSparepart[];
    unmatchedItems: UnmatchedSparepart[];
    unmatchedNames: string[];
    isEmergencyMentioned: boolean;
}

interface AtkItemRow {
    id: string;
    name: string;
    unit: string | null;
    stock_quantity: number | null;
    price: number | null;
}

const GROQ_API_KEY = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY || "";
const AI_MODELS = [
    process.env.GROQ_MODEL || "llama-3.1-8b-instant",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
];

function extractExplicitPrices(text: string): number[] {
    const prices: number[] = [];
    const rpMatches = text.matchAll(/(?:rp\.?\s*|harga\s+)(\d[\d.]*)/gi);
    for (const m of rpMatches) {
        const digits = (m[1] || "").replace(/\./g, "");
        const val = Number.parseInt(digits, 10);
        if (!Number.isNaN(val) && val > 0) prices.push(val);
    }
    const shortMatches = text.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(rb|ribu|k)\b/gi);
    for (const m of shortMatches) {
        const num = Number.parseFloat((m[1] || "0").replace(",", "."));
        if (!Number.isNaN(num) && num > 0) prices.push(Math.round(num * 1000));
    }
    return prices;
}

/**
 * Extracts sparepart/material usage (and optional purchase price / emergency flag)
 * from WhatsApp completion notes using Groq AI and matches against active `atk_items`.
 */
export async function resolveSparepartsFromTextWithAI({
    notesText,
    unitScope,
}: {
    notesText: string;
    unitScope: UnitScope;
}): Promise<SparepartResolutionResult> {
    const cleanNotes = notesText.trim();
    const explicitPrices = extractExplicitPrices(cleanNotes);
    const hasEmergencyKeyword =
        /#dadakan|#belidadakan|beli\s+dadakan|beli\s+sendiri|beli\s+luar/i.test(cleanNotes) ||
        explicitPrices.length > 0;

    if (!cleanNotes || !GROQ_API_KEY) {
        return {
            matchedParts: [],
            unmatchedItems: [],
            unmatchedNames: [],
            isEmergencyMentioned: hasEmergencyKeyword,
        };
    }

    try {
        const supabase = createAdminClient();
        const { data: items, error } = await supabase
            .from("atk_items")
            .select("id, name, unit, stock_quantity, price")
            .eq("unit_scope", unitScope)
            .eq("is_active", true)
            .order("name", { ascending: true });

        if (error || !items) {
            return {
                matchedParts: [],
                unmatchedItems: [],
                unmatchedNames: [],
                isEmergencyMentioned: hasEmergencyKeyword,
            };
        }

        const catalog = (items as AtkItemRow[]).map((i) => ({
            id: i.id,
            name: i.name,
            unit: i.unit || "pcs",
        }));

        const prompt = `Kamu adalah asisten pencatatan pemakaian sparepart/material rumah sakit.
Dari catatan penyelesaian teknisi di bawah, ekstrak SEMUA barang/sparepart/material yang dipakai beserta jumlah dan harga beli satuan (jika disebut), lalu cocokkan dengan daftar barang gudang (JSON).
Aturan:
- Jika catatan TIDAK menyebutkan pemakaian barang/sparepart sama sekali, kembalikan array kosong.
- Cocokkan nama barang dengan toleransi singkatan atau salah ketik (misal: "rj45" -> "Konektor RJ45", "mcb 16a" -> "MCB 16A", "utp" -> "Kabel UTP").
- Jika jumlah tidak disebut secara eksplisit, gunakan 1. Jumlah harus bilangan bulat positif.
- Jika disebut harga (misal "Rp85.000", "85rb", "harga 50000"), ubah menjadi angka rupiah satuan (unit_price), atau null jika tidak disebut.
- Jika barang jelas dipakai/dibeli tapi TIDAK ada di daftar barang gudang, masukkan ke "unmatched" dengan format {"name":"...","quantity":1,"unit":"pcs","unit_price":0}.

Catatan Teknisi: "${cleanNotes}"

Daftar Barang Gudang (${unitScope.toUpperCase()}):
${JSON.stringify(catalog)}

Balas HANYA JSON valid tanpa markdown dengan format:
{"matched":[{"item_id":"<id>","quantity":1,"unit_price":null}],"unmatched":[{"name":"...","quantity":1,"unit":"pcs","unit_price":0}]}`;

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
                        max_tokens: 400,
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
                    matched?: { item_id?: string; quantity?: number; unit_price?: number | null }[];
                    unmatched?: (string | { name?: string; quantity?: number; unit?: string; unit_price?: number })[];
                };

                const itemMap = new Map((items as AtkItemRow[]).map((i) => [i.id, i]));
                const aggregated = new Map<string, { qty: number; priceOverride: number | null }>();

                for (const entry of parsed.matched || []) {
                    if (!entry.item_id || !itemMap.has(entry.item_id)) continue;
                    const qty = Math.max(1, Math.round(Number(entry.quantity) || 1));
                    const priceOv =
                        typeof entry.unit_price === "number" && entry.unit_price > 0
                            ? Math.round(entry.unit_price)
                            : null;
                    const prev = aggregated.get(entry.item_id);
                    aggregated.set(entry.item_id, {
                        qty: (prev?.qty || 0) + qty,
                        priceOverride: priceOv ?? prev?.priceOverride ?? null,
                    });
                }

                const matchedParts: MatchedSparepart[] = [];
                for (const [itemId, info] of aggregated.entries()) {
                    const row = itemMap.get(itemId)!;
                    const stockQty = typeof row.stock_quantity === "number" ? row.stock_quantity : 0;
                    matchedParts.push({
                        item_id: row.id,
                        name: row.name,
                        unit: row.unit || "pcs",
                        quantity: info.qty,
                        stockQuantity: stockQty,
                        price: typeof row.price === "number" ? row.price : 0,
                        unitPriceOverride: info.priceOverride,
                        lowStockWarning: stockQty < info.qty,
                    });
                }

                const unmatchedItems: UnmatchedSparepart[] = [];
                for (const u of parsed.unmatched || []) {
                    if (typeof u === "string" && u.trim()) {
                        unmatchedItems.push({
                            name: u.trim(),
                            quantity: 1,
                            unit: "pcs",
                            unitPrice: 0,
                        });
                    } else if (u && typeof u === "object" && u.name?.trim()) {
                        unmatchedItems.push({
                            name: u.name.trim(),
                            quantity: Math.max(1, Math.round(Number(u.quantity) || 1)),
                            unit: u.unit?.trim() || "pcs",
                            unitPrice: Math.max(0, Math.round(Number(u.unit_price) || 0)),
                        });
                    }
                }

                const fallbackPrice = explicitPrices.length === 1 ? explicitPrices[0] : 0;
                if (fallbackPrice > 0) {
                    const itemsWithoutPrice = [
                        ...matchedParts.filter((p) => p.lowStockWarning && !p.unitPriceOverride),
                        ...unmatchedItems.filter((u) => u.unitPrice <= 0),
                    ];
                    if (itemsWithoutPrice.length === 1) {
                        const target = itemsWithoutPrice[0];
                        if ("unitPriceOverride" in target) {
                            target.unitPriceOverride = fallbackPrice;
                        } else {
                            target.unitPrice = fallbackPrice;
                        }
                    }
                }

                const hasPriceMention =
                    explicitPrices.length > 0 ||
                    matchedParts.some((p) => p.unitPriceOverride !== null) ||
                    unmatchedItems.some((u) => u.unitPrice > 0);

                return {
                    matchedParts,
                    unmatchedItems,
                    unmatchedNames: unmatchedItems.map((u) => u.name),
                    isEmergencyMentioned: hasEmergencyKeyword || hasPriceMention,
                };
            } catch {
                clearTimeout(timeoutId);
                continue;
            }
        }

        return {
            matchedParts: [],
            unmatchedItems: [],
            unmatchedNames: [],
            isEmergencyMentioned: hasEmergencyKeyword,
        };
    } catch (err) {
        console.warn("resolveSparepartsFromTextWithAI error:", err);
        return {
            matchedParts: [],
            unmatchedItems: [],
            unmatchedNames: [],
            isEmergencyMentioned: hasEmergencyKeyword,
        };
    }
}
