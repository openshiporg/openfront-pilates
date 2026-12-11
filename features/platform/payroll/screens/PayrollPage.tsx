import { randomUUID } from "node:crypto";
import { CalendarRange, HandCoins, ListChecks } from "lucide-react";
import { requireDashboardUser } from "@/features/platform/lib/current-user";
import { PageContainer } from "@/features/dashboard/components/PageContainer";
import { Button } from "@/components/ui/button";
import {
  DataTable, Disclosure, EmptyBlock, FieldInput, FormField, NativeSelect, Notice, Panel, PanelBody, PanelHeader, PlatformBody, PlatformHeader, StatusPill, Td, Th, Tr, humanize,
} from "@/features/platform/components/platform-ui";
import { formatMinorUnits } from "@/features/platform/lib/currency";
import { firstParam } from "@/features/platform/lib/search-params";
import { addPayLineAction, loadPayroll, lockPayrollRunAction, markPayrollPaidAction, openPayrollRunAction, savePayRateAction } from "../actions/payroll";
import { ExportRunButton } from "./ExportRunButton";

const day = (value: string) => new Date(value).toISOString().slice(0, 10);
const major = (cents?: number | null) => ((cents ?? 0) / 100).toFixed(2);

function RateField({ name, label, value, hint }: { name: string; label: string; value?: number | null; hint?: string }) {
  return <FormField label={label} hint={hint}><FieldInput name={name} inputMode="decimal" defaultValue={major(value)} required /></FormField>;
}

export default async function PayrollPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  await requireDashboardUser();
  const params = (await searchParams) ?? {};
  const notice = firstParam(params.notice, 300);
  const error = firstParam(params.error, 300);
  const loaded = await loadPayroll();
  const data = loaded.ok ? loaded.data : null;
  const canManage = Boolean(data?.canManage);
  const instructors: any[] = data?.instructors ?? [];
  const lines: any[] = data?.lines ?? [];
  const runs: any[] = data?.runs ?? [];
  const nameOf = new Map(instructors.map((row) => [row.id, row.name || "Instructor"]));
  const open = lines.filter((line) => line.status === "accrued" && !line.runId);
  const header = <PlatformHeader title="Payroll" description="Pay rates, what each instructor has earned from closed classes and sessions, and pay runs." />;
  const breadcrumbs = [{ type: "link" as const, label: "Dashboard", href: "/dashboard" }, { type: "page" as const, label: "Platform" }, { type: "page" as const, label: "Payroll" }];

  return (
    <PageContainer title="Payroll" header={header} breadcrumbs={breadcrumbs}>
      <PlatformBody>
        {!loaded.ok ? <Notice tone="warning" role="alert">{loaded.error}</Notice> : null}
        {notice ? <Notice tone="positive" role="status">{notice}</Notice> : null}
        {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}

        {data ? (
          <>
            <Panel>
              <PanelHeader icon={ListChecks} title="Earned, not yet in a run" count={open.length} description="A line is written when a class is closed or a private session is completed. Each shows how it was worked out." />
              {!open.length ? <EmptyBlock compact title="Nothing waiting" description="Close a class from its roster to add its pay line." /> : (
                <DataTable label="Open pay lines">
                  <thead><Tr><Th>Date</Th><Th>Instructor</Th><Th>Work</Th><Th>How it was worked out</Th><Th align="right">Amount</Th></Tr></thead>
                  <tbody>
                    {open.map((line) => (
                      <Tr key={line.id}><Td>{day(line.workDate)}</Td><Td>{nameOf.get(line.instructorId) ?? "Instructor"}</Td><Td>{humanize(line.kind)}{line.headcount ? ` · ${line.headcount} attended` : ""}</Td><Td className="text-muted-foreground">{line.rule}{line.note ? ` · ${line.note}` : ""}</Td><Td align="right">{formatMinorUnits(line.amount, line.currencyCode || "USD")}</Td></Tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
              {canManage && instructors.length ? (
                <PanelBody>
                  <Disclosure summary="Add hours or an adjustment">
                    <form action={addPayLineAction} className="grid gap-3 sm:grid-cols-2">
                      <input type="hidden" name="requestKey" value={randomUUID()} />
                      <FormField label="Instructor"><NativeSelect name="instructorId" required>{instructors.map((row) => <option key={row.id} value={row.id}>{row.name || "Instructor"}</option>)}</NativeSelect></FormField>
                      <FormField label="Type"><NativeSelect name="kind" defaultValue="hourly"><option value="hourly">Hourly work</option><option value="adjustment">Adjustment</option></NativeSelect></FormField>
                      <FormField label="Date worked"><FieldInput name="workDate" type="date" required /></FormField>
                      <FormField label="Minutes" hint="For hourly work, paid at the instructor’s hourly rate."><FieldInput name="minutes" type="number" min={1} max={1440} /></FormField>
                      <FormField label="Adjustment amount" hint="For an adjustment. Use a minus sign to deduct."><FieldInput name="amount" inputMode="decimal" placeholder="25.00" /></FormField>
                      <FormField label="Note"><FieldInput name="note" required minLength={3} maxLength={500} /></FormField>
                      <div className="sm:col-span-2 flex justify-end"><Button type="submit" variant="outline">Add line</Button></div>
                    </form>
                  </Disclosure>
                </PanelBody>
              ) : null}
            </Panel>

            {canManage ? (
              <Panel>
                <PanelHeader icon={CalendarRange} title="Pay runs" count={runs.length} description="Open a run for a period, lock it, pay your instructors, then record each payment here." />
                <PanelBody>
                  <form action={openPayrollRunAction} className="flex flex-wrap items-end gap-3">
                    <FormField label="From"><FieldInput name="from" type="date" required /></FormField>
                    <FormField label="To (inclusive)"><FieldInput name="to" type="date" required /></FormField>
                    <Button type="submit">Open run</Button>
                  </form>
                </PanelBody>
                {!runs.length ? <EmptyBlock compact title="No pay runs yet" /> : (
                  <DataTable label="Pay runs" minWidth="48rem">
                    <thead><Tr><Th>Period</Th><Th>State</Th><Th align="right">Total</Th><Th>Paid</Th><Th>Action</Th></Tr></thead>
                    <tbody>
                      {runs.map((run) => {
                        const payouts: any[] = Array.isArray(run.payouts) ? run.payouts : [];
                        const inRun = [...new Set(lines.filter((line) => line.runId === run.id).map((line) => line.instructorId))];
                        const unpaid = inRun.filter((id) => !payouts.some((payout) => payout.instructorId === id));
                        const last = new Date(run.periodEnd); last.setUTCDate(last.getUTCDate() - 1);
                        return (
                          <Tr key={run.id}>
                            <Td>{day(run.periodStart)} to {day(last.toISOString())}</Td>
                            <Td><StatusPill tone={run.status === "paid" ? "positive" : run.status === "locked" ? "warning" : "info"}>{humanize(run.status)}</StatusPill></Td>
                            <Td align="right">{formatMinorUnits(run.total ?? 0, "USD")}</Td>
                            <Td className="text-xs text-muted-foreground">{payouts.length ? payouts.map((payout) => `${payout.name || "Instructor"} ${formatMinorUnits(payout.amount, "USD")} · ${humanize(payout.method)}${payout.reference ? ` ${payout.reference}` : ""}`).join("; ") : "—"}</Td>
                            <Td>
                              <div className="flex flex-wrap items-start gap-2">
                                <ExportRunButton runId={run.id} />
                                {run.status === "draft" ? <form action={lockPayrollRunAction}><input type="hidden" name="runId" value={run.id} /><Button type="submit" size="sm">Lock run</Button></form> : null}
                                {run.status === "locked" && unpaid.length ? (
                                  <Disclosure summary="Record payment">
                                    <form action={markPayrollPaidAction} className="grid gap-2">
                                      <input type="hidden" name="runId" value={run.id} />
                                      <fieldset className="grid gap-1 text-sm"><legend className="mb-1 text-xs text-muted-foreground">Paid to</legend>{unpaid.map((id) => <label key={id} className="flex items-center gap-2"><input type="checkbox" name="instructorId" value={id} defaultChecked /> {nameOf.get(id) ?? "Instructor"}</label>)}</fieldset>
                                      <FormField label="Paid by"><NativeSelect name="method" defaultValue="bank_transfer"><option value="bank_transfer">Bank transfer</option><option value="payroll_provider">Payroll provider</option><option value="check">Check</option><option value="cash">Cash</option><option value="other">Other</option></NativeSelect></FormField>
                                      <FormField label="Reference" optional><FieldInput name="reference" maxLength={200} /></FormField>
                                      <Button type="submit" size="sm">Record payment</Button>
                                    </form>
                                  </Disclosure>
                                ) : null}
                              </div>
                            </Td>
                          </Tr>
                        );
                      })}
                    </tbody>
                  </DataTable>
                )}
              </Panel>
            ) : null}

            <Panel>
              <PanelHeader icon={HandCoins} title="Rates" count={instructors.length} description="A class pays the base plus a bonus for each client above the threshold, never less than the floor. A new rate applies from its start date; earlier work keeps its rate." />
              {!instructors.length ? <EmptyBlock compact title="No instructors yet" /> : (
                <ul className="divide-y">
                  {instructors.map((row) => {
                    const rate = row.currentRate;
                    const code = rate?.currencyCode || "USD";
                    return (
                      <li key={row.id} className="grid gap-3 px-4 py-4 sm:px-5">
                        <div>
                          <p className="text-sm font-semibold">{row.name || "Instructor"}</p>
                          <p className="text-sm text-muted-foreground">{rate ? `Class ${formatMinorUnits(rate.classBase, code)} + ${formatMinorUnits(rate.perHeadBonus, code)} per client above ${rate.bonusAbove}, floor ${formatMinorUnits(rate.floor, code)} · private ${formatMinorUnits(rate.privateAmount, code)} · duet ${formatMinorUnits(rate.duetAmount, code)} · trio ${formatMinorUnits(rate.trioAmount, code)} · hourly ${formatMinorUnits(rate.hourlyAmount, code)} · from ${day(rate.effectiveFrom)}` : "No rate set: closed classes pay nothing until one is saved."}</p>
                        </div>
                        {canManage ? (
                          <Disclosure summary={rate ? "Change rate" : "Set rate"}>
                            <form action={savePayRateAction} className="grid gap-3 sm:grid-cols-4">
                              <input type="hidden" name="instructorId" value={row.id} /><input type="hidden" name="currencyCode" value={code} />
                              <RateField name="classBase" label="Class base" value={rate?.classBase} />
                              <RateField name="perHeadBonus" label="Bonus per client" value={rate?.perHeadBonus} />
                              <FormField label="Bonus above (clients)"><FieldInput name="bonusAbove" type="number" min={0} max={500} defaultValue={rate?.bonusAbove ?? 0} required /></FormField>
                              <RateField name="floor" label="Class floor" value={rate?.floor} />
                              <RateField name="privateAmount" label="Private" value={rate?.privateAmount} />
                              <RateField name="duetAmount" label="Duet" value={rate?.duetAmount} />
                              <RateField name="trioAmount" label="Trio" value={rate?.trioAmount} />
                              <RateField name="hourlyAmount" label="Hourly" value={rate?.hourlyAmount} />
                              <FormField label="Applies from" optional hint="Empty means from now."><FieldInput name="effectiveFrom" type="date" /></FormField>
                              <div className="sm:col-span-4 flex justify-end"><Button type="submit" variant="outline">Save rate</Button></div>
                            </form>
                          </Disclosure>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </>
        ) : null}
      </PlatformBody>
    </PageContainer>
  );
}
