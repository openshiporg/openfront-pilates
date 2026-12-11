"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportPayrollRunAction } from "../actions/payroll";

export function ExportRunButton({ runId }: { runId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const download = () => startTransition(async () => {
    const result = await exportPayrollRunAction(runId);
    if (!result.ok) { setError(result.error); return; }
    setError(null);
    const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url; link.download = result.filename; link.click();
    URL.revokeObjectURL(url);
  });
  return <span className="inline-grid gap-1"><Button type="button" size="sm" variant="outline" onClick={download} disabled={pending}><Download aria-hidden /> {pending ? "Exporting…" : "Export CSV"}</Button>{error ? <span role="alert" className="text-xs text-rose-700 dark:text-rose-400">{error}</span> : null}</span>;
}
