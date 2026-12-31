import { getIpsrsQueueData } from "@/lib/ipsrs-queue";
import { IpsrsTvBoard } from "./_components/ipsrs-tv-board";

export const metadata = {
    title: "Layar TV Antrian IPSRS | SI-Mantap",
};

export const dynamic = "force-dynamic";

export default async function IpsrsQueueTvPage() {
    const initialData = await getIpsrsQueueData();
    return <IpsrsTvBoard initialData={initialData} />;
}
