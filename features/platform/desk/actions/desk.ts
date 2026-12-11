"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { studioGraphql } from "@/features/platform/lib/studio-graphql";
import { staffActionError } from "@/features/platform/lib/action-error";

const DESK = "/dashboard/platform/desk";

function back(params: Record<string, string>): never {
  const search = new URLSearchParams(params);
  redirect(`${DESK}?${search}`);
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function loadDesk(organizationId: string, search: string, memberId: string) {
  const term = search.slice(0, 100);
  const response = await studioGraphql<any>(`
    query DeskWorkspace($members: MemberWhereInput!, $loadMembers: Boolean!, $org: ID!) {
      members(where: $members, take: 12, orderBy: [{ name: asc }]) @include(if: $loadMembers) { id name email phone }
      classPacks(where: { organization: { id: { equals: $org } }, isActive: { equals: true } }, orderBy: [{ sortOrder: asc }, { price: asc }], take: 100) { id name kind quantity price validDays introOnly }
      membershipTiers(orderBy: [{ monthlyPrice: asc }], take: 50) { id name monthlyPrice }
      fees(where: { status: { in: ["owed", "assessed", "charged"] } }, orderBy: [{ createdAt: desc }], take: 50) { id kind amount currencyCode status failureMessage createdAt member { id name email } }
      studioSettings: studioSettingsItems(take: 1) { currencyCode dropInPrice }
    }
  `, { members: term ? { status: { equals: "active" }, OR: [{ name: { contains: term, mode: "insensitive" } }, { email: { contains: term, mode: "insensitive" } }] } : { id: { equals: "__none__" } }, loadMembers: Boolean(term), org: organizationId });
  if (!response.success) return { ok: false as const, error: staffActionError(response, "The front desk could not be loaded. Refresh to try again.") };
  let client: any = null;
  let credits: any = null;
  if (memberId) {
    const detail = await studioGraphql<any>(`
      query DeskClient($id: ID!) { member(where: { id: $id }) { id name email phone } myCredits(memberId: $id) }
    `, { id: memberId });
    if (detail.success) { client = detail.data.member; credits = detail.data.myCredits; }
  }
  return { ok: true as const, data: response.data, client, credits };
}

/** Records a pack, membership or drop-in the client paid for at the desk. */
export async function sellAtDeskAction(form: FormData): Promise<void> {
  const memberId = text(form, "memberId");
  const purpose = text(form, "purpose");
  const data: Record<string, unknown> = {
    purpose, memberId, method: text(form, "method"), reference: text(form, "reference"), idempotencyKey: text(form, "requestKey"),
    receivedAmount: Number(text(form, "receivedAmount")),
  };
  if (purpose === "pack") data.classPackId = text(form, "itemId");
  if (purpose === "membership") data.membershipTierId = text(form, "itemId");
  const response = await studioGraphql<any>(`mutation SellAtDesk($data: JSON!) { sellAtDesk(data: $data) }`, { data });
  // A failed answer does not prove the sale failed. The same request key goes back to the form, so
  // pressing again records nothing new if the first attempt did go through.
  if (!response.success) back({
    member: memberId, error: staffActionError(response, "The sale was not recorded. Check the details and try again."),
    retryKey: String(data.idempotencyKey), retryItem: text(form, "itemId"), retryMethod: String(data.method), retryReference: text(form, "reference"),
  });
  revalidatePath(DESK);
  const sale = response.data.sellAtDesk;
  back({ member: memberId, notice: `${sale?.reused ? "This sale was already recorded" : "Sale recorded"}. Payment ${sale?.paymentId ?? ""}`.trim() });
}

export async function feeAction(form: FormData): Promise<void> {
  const feeId = text(form, "feeId");
  const operation = text(form, "operation");
  const response = operation === "pay"
    ? await studioGraphql(`mutation DeskPayFee($feeId: ID!, $method: String, $reference: String) { payFee(feeId: $feeId, method: $method, reference: $reference) }`, { feeId, method: text(form, "method"), reference: text(form, "reference") })
    : operation === "waive"
      ? await studioGraphql(`mutation DeskWaiveFee($feeId: ID!, $reason: String!) { waiveFee(feeId: $feeId, reason: $reason) }`, { feeId, reason: text(form, "reason") })
      : await studioGraphql(`mutation DeskRefundFee($feeId: ID!, $reason: String!) { refundFee(feeId: $feeId, reason: $reason) }`, { feeId, reason: text(form, "reason") });
  if (!response.success) back({ error: staffActionError(response, "The fee was not changed. Try again.") });
  revalidatePath(DESK);
  back({ notice: operation === "pay" ? "Fee paid" : operation === "waive" ? "Fee waived" : "Fee refunded" });
}

/** Adds or removes credits on a grant, or issues complimentary credits, with a reason. */
export async function adjustCreditsAction(form: FormData): Promise<void> {
  const memberId = text(form, "memberId");
  const response = await studioGraphql(`
    mutation DeskAdjustCredits($memberId: ID!, $grantId: ID, $delta: Int!, $reason: String!, $kind: String, $validDays: Int, $idempotencyKey: String!) {
      adjustCredits(memberId: $memberId, grantId: $grantId, delta: $delta, reason: $reason, kind: $kind, validDays: $validDays, idempotencyKey: $idempotencyKey)
    }
  `, { memberId, grantId: text(form, "grantId") || null, delta: Number(text(form, "delta")), reason: text(form, "reason"), kind: text(form, "kind") || null, validDays: Number(text(form, "validDays")) || null, idempotencyKey: text(form, "requestKey") });
  if (!response.success) back({ member: memberId, error: staffActionError(response, "Credits were not changed. Try again.") });
  revalidatePath(DESK);
  back({ member: memberId, notice: "Credits updated" });
}
