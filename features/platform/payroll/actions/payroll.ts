"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { studioGraphql } from "@/features/platform/lib/studio-graphql";
import { staffActionError } from "@/features/platform/lib/action-error";
import { parseMajorUnitsToMinor } from "@/features/platform/lib/currency";

const PAYROLL = "/dashboard/platform/payroll";
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function done(response: { success: boolean; error?: string; errors?: any }, notice: string, fallback: string): never {
  if (!response.success) redirect(`${PAYROLL}?error=${encodeURIComponent(staffActionError(response as any, fallback))}`);
  revalidatePath(PAYROLL);
  redirect(`${PAYROLL}?notice=${encodeURIComponent(notice)}`);
}

export async function loadPayroll() {
  const response = await studioGraphql<{ payrollWorkspace: any }>(`query PayrollWorkspace { payrollWorkspace }`);
  if (!response.success) return { ok: false as const, error: staffActionError(response, "Payroll could not be loaded. Refresh to try again.") };
  return { ok: true as const, data: response.data.payrollWorkspace };
}

export async function savePayRateAction(form: FormData): Promise<void> {
  const currency = text(form, "currencyCode") || "USD";
  const money = (key: string) => parseMajorUnitsToMinor(text(form, key) || "0", currency);
  let data: Record<string, unknown>;
  try {
    data = {
      classBase: money("classBase"), perHeadBonus: money("perHeadBonus"), bonusAbove: Number(text(form, "bonusAbove") || 0), floor: money("floor"),
      privateAmount: money("privateAmount"), duetAmount: money("duetAmount"), trioAmount: money("trioAmount"), hourlyAmount: money("hourlyAmount"),
      currencyCode: currency, effectiveFrom: text(form, "effectiveFrom") ? new Date(`${text(form, "effectiveFrom")}T00:00:00Z`).toISOString() : null,
    };
  } catch {
    redirect(`${PAYROLL}?error=${encodeURIComponent("Enter each rate as an amount, for example 45.00.")}`);
  }
  const response = await studioGraphql(`mutation SavePayRate($instructorId: ID!, $data: JSON!) { savePayRate(instructorId: $instructorId, data: $data) }`, { instructorId: text(form, "instructorId"), data });
  done(response, "Rate saved. It applies to work from its start date.", "The rate was not saved. Try again.");
}

export async function addPayLineAction(form: FormData): Promise<void> {
  const kind = text(form, "kind");
  let amount: number | null = null;
  if (kind === "adjustment") {
    const raw = text(form, "amount");
    try { amount = (raw.startsWith("-") ? -1 : 1) * parseMajorUnitsToMinor(raw.replace(/^[-+]/, ""), "USD"); } catch { redirect(`${PAYROLL}?error=${encodeURIComponent("Enter the adjustment as an amount, for example 25.00 or -25.00.")}`); }
  }
  const response = await studioGraphql(`
    mutation AddPayLine($instructorId: ID!, $kind: String!, $workDate: String!, $minutes: Int, $amount: Int, $note: String!, $idempotencyKey: String!) {
      addPayLine(instructorId: $instructorId, kind: $kind, workDate: $workDate, minutes: $minutes, amount: $amount, note: $note, idempotencyKey: $idempotencyKey)
    }
  `, { instructorId: text(form, "instructorId"), kind, workDate: `${text(form, "workDate")}T12:00:00Z`, minutes: kind === "hourly" ? Number(text(form, "minutes")) : null, amount, note: text(form, "note"), idempotencyKey: text(form, "requestKey") });
  done(response, "Pay line added.", "The pay line was not added. Try again.");
}

export async function openPayrollRunAction(form: FormData): Promise<void> {
  const to = new Date(`${text(form, "to")}T00:00:00Z`);
  if (Number.isFinite(to.getTime())) to.setUTCDate(to.getUTCDate() + 1);
  const response = await studioGraphql(`mutation OpenPayrollRun($from: String!, $to: String!) { openPayrollRun(from: $from, to: $to) }`, { from: `${text(form, "from")}T00:00:00Z`, to: Number.isFinite(to.getTime()) ? to.toISOString() : "" });
  done(response, "Payroll run opened.", "The run was not opened. Check the dates.");
}

export async function lockPayrollRunAction(form: FormData): Promise<void> {
  const response = await studioGraphql(`mutation LockPayrollRun($runId: ID!) { lockPayrollRun(runId: $runId) }`, { runId: text(form, "runId") });
  done(response, "Run locked. Its lines can no longer change.", "The run was not locked. Try again.");
}

export async function markPayrollPaidAction(form: FormData): Promise<void> {
  const payouts = form.getAll("instructorId").map((id) => ({ instructorId: String(id), method: text(form, "method"), reference: text(form, "reference") }));
  const response = await studioGraphql(`mutation MarkPayrollPaid($runId: ID!, $payouts: JSON!) { markPayrollPaid(runId: $runId, payouts: $payouts) }`, { runId: text(form, "runId"), payouts });
  done(response, "Payment recorded.", "The payment was not recorded. Try again.");
}

export async function exportPayrollRunAction(runId: string): Promise<{ ok: true; filename: string; csv: string } | { ok: false; error: string }> {
  const response = await studioGraphql<{ exportPayrollRun: { filename: string; csv: string } }>(`query ExportPayrollRun($runId: ID!) { exportPayrollRun(runId: $runId) }`, { runId });
  if (!response.success) return { ok: false, error: staffActionError(response, "The export could not be made. Try again.") };
  return { ok: true, ...response.data.exportPayrollRun };
}
