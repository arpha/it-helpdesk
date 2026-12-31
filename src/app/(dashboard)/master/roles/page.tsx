import { redirect } from "next/navigation";
import { getRolesMatrixData } from "./actions";
import { RolesClient } from "./_components/roles-client";

export const metadata = {
    title: "Role & Hak Akses | SI-Mantap",
};

export const dynamic = "force-dynamic";

export default async function RolesPage() {
    const res = await getRolesMatrixData();
    if (!res.success || !res.data) {
        redirect("/dashboard");
    }

    return <RolesClient initialData={res.data} />;
}
