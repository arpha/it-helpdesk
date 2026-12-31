import { NextResponse } from "next/server";
import { getIpsrsQueueData } from "@/lib/ipsrs-queue";

export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const data = await getIpsrsQueueData();
        return NextResponse.json(data);
    } catch (error) {
        console.error("IPSRS Queue API Error:", error);
        return NextResponse.json(
            { error: "Gagal memuat data antrian IPSRS" },
            { status: 500 }
        );
    }
}
