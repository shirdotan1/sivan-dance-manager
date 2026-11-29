import type { Metadata } from "next";
import { Suspense } from "react";
import { MaterialBank } from "@/components/materials/MaterialBank";
import { getMainMaterialProjects, getMaterialUsage, getMaterials } from "@/lib/data/queries";

export const metadata: Metadata = { title: "בנק חומרים" };

/** ?item=<id> (from the search) opens the bank on that material, its usage list expanded. */
export default function MaterialsPage({ searchParams }: PageProps<"/materials">) {
  return (
    <>
      <h1 className="mb-2">בנק חומרים</h1>
      <p className="mb-6 text-muted">שירים, סרטונים, קישורים והערות לשיעורים ולאימונים.</p>
      <Suspense fallback={<p className="text-muted">טוען חומרים…</p>}>
        <MaterialBankLoader searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function MaterialBankLoader({ searchParams }: Pick<PageProps<"/materials">, "searchParams">) {
  const { item } = await searchParams;
  const [materials, usage, mainOf] = await Promise.all([getMaterials(), getMaterialUsage(), getMainMaterialProjects()]);
  return <MaterialBank materials={materials} usage={usage} mainOf={mainOf} item={Array.isArray(item) ? item[0] : item} />;
}
