import React from "react";
import { loadArbixWorkspace } from "@/lib/workspace-data";
import { ArbitrageWorkspace } from "@/components/ArbitrageWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialData = await loadArbixWorkspace();

  return <ArbitrageWorkspace initialData={initialData} />;
}
