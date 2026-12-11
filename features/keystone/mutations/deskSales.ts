import type { Context } from ".keystone/types";
import { currentRoleActor } from "../access/currentRoleActor";
import { guardKeystonePrismaResults } from "../lib/prisma-result";
import { ensureMonthlyCreditGrant } from "../lib/membership-credits";
import { assertPackEligible, grantPack } from "./packs";
import { createCapacityControlledBookingInTransaction, lockTransactionKey } from "./classCapacity";
import { hashAppointmentRequest } from "./appointmentEvidence";
import { quoteRetailSaleAtomic, sellRetailAtomic } from "./retailLifecycle";

/** Real desk tender, not provider success: staff attest to cash/terminal/bank receipt. */
export async function sellAtDesk(_r: unknown, { data }: { data: any }, context: Context) {
  const actor = await currentRoleActor(context);
  if (!actor.canManageAllRecords && !actor.canManageCheckIns) throw new Error("Desk sales permission required");
  const d = data || {};
  if (!["cash", "terminal", "bank_transfer"].includes(d.method)) throw new Error("Select cash, terminal or bank transfer");
  if (!String(d.reference || "").trim()) throw new Error("A receipt or settlement reference is required");
  if (!String(d.idempotencyKey || "").trim() || d.idempotencyKey.length > 200) throw new Error("A request key is required");
  if (!Number.isSafeInteger(d.receivedAmount) || d.receivedAmount < 0) throw new Error("Enter the actual received amount in minor currency units");
  const db = guardKeystonePrismaResults(context.prisma as any);
  if (d.purpose === "retail") {
    const retailActor = { ...actor, canManageRetail: true };
    const quote: any = await quoteRetailSaleAtomic(db, { locationId: d.locationId, lines: d.lines }, retailActor);
    return sellRetailAtomic(db, { locationId: d.locationId, lines: d.lines, quoteToken: quote.quoteToken, requestKey: d.idempotencyKey, tender: d.method === "cash" ? "cash" : "external", paymentReference: d.reference, settledAmount: d.receivedAmount }, retailActor);
  }
  return db.$transaction(async (tx: any) => {
    await lockTransactionKey(tx, `desk-sale:${actor.organizationId}:${d.idempotencyKey}`);
    const requestHash = hashAppointmentRequest(d);
    const reference = `desk:${actor.organizationId}:${d.idempotencyKey}`;
    const existing = await tx.payment.findFirst({ where: { organizationId: actor.organizationId, stripePaymentIntentId: reference } });
    if (existing) {
      if (existing.metadata?.requestHash !== requestHash) throw new Error("Sale key was already used with different details");
      return { paymentId: existing.id, ...existing.metadata.result, reused: true };
    }
    const member = await tx.member.findFirst({ where: { id: d.memberId, organizationId: actor.organizationId, status: "active" } });
    if (!member?.userId) throw new Error("An active client with an account is required");
    if (d.purpose !== "drop_in") await lockTransactionKey(tx, `member:${member.id}`);
    const settings = await tx.studioSettings.findFirst({ where: { organizationId: actor.organizationId } });
    const currencyCode = settings?.currencyCode || "USD";
    let expected: number, pack: any = null, tier: any = null, instance: any = null;
    if (d.purpose === "pack") {
      pack = await tx.classPack.findFirst({ where: { id: d.classPackId, organizationId: actor.organizationId, isActive: true } });
      if (!pack) throw new Error("Pack not found");
      await assertPackEligible(tx, actor.organizationId, member, pack);
      expected = pack.price;
    } else if (d.purpose === "membership") {
      tier = await tx.membershipTier.findFirst({ where: { id: d.membershipTierId, organizationId: actor.organizationId } });
      if (!tier) throw new Error("Membership tier not found");
      if (await tx.membership.count({ where: { organizationId: actor.organizationId, memberId: member.userId, status: { in: ["active", "frozen", "cancelling", "past_due"] } } })) throw new Error("Client already has a membership; manage it in Billing");
      expected = Math.round(Number(tier.monthlyPrice) * 100);
    } else if (d.purpose === "drop_in") {
      instance = await tx.classInstance.findFirst({ where: { id: d.classInstanceId, organizationId: actor.organizationId } });
      if (!instance) throw new Error("Class not found");
      expected = settings?.dropInPrice ?? 4000;
    } else throw new Error("Sale purpose is drop_in, pack, membership or retail");
    if (d.receivedAmount !== expected) throw new Error(`The received amount must equal the catalogue price: ${expected} ${currencyCode} minor units`);
    const payment = await tx.payment.create({ data: { organizationId: actor.organizationId, memberId: member.id, stripePaymentIntentId: reference, amount: expected, currencyCode, purpose: d.purpose, method: d.method, status: "succeeded", recordedById: actor.userId, metadata: { reference: d.reference, requestHash } } });
    let result: any;
    if (pack) {
      const { grant } = await grantPack(tx, { organizationId: actor.organizationId, memberId: member.id, pack, sourceKey: `payment:${payment.id}`, paymentId: payment.id, actorId: actor.userId });
      result = { grantId: grant.id };
    } else if (tier) {
      const start = new Date(), end = new Date(start);
      const period = tier.billingPeriod || "month";
      if (period === "month") end.setUTCMonth(end.getUTCMonth() + 1);
      else end.setUTCDate(end.getUTCDate() + (period === "week" ? 7 : period === "fortnight" ? 14 : 28));
      const membership = await tx.membership.create({ data: { organizationId: actor.organizationId, memberId: member.userId, tierId: tier.id, status: "active", startDate: start, nextBillingDate: end, creditPeriodStart: start, creditPeriodEnd: end, billingCycle: "monthly", agreementSnapshot: { ...tier, billingPeriod: period, amount: expected, tender: d.method, renewal: "desk", classCreditsPerMonth: tier.classCreditsPerMonth } } });
      await ensureMonthlyCreditGrant(tx, { ...membership, tier }, start);
      result = { membershipId: membership.id, paidThrough: end.toISOString() };
    } else {
      const session = await tx.paymentSession.create({ data: { organizationId: actor.organizationId, userId: member.userId, status: "completed", amount: expected, currencyCode, billingCycle: "drop_in", idempotencyKey: reference, completedAt: new Date() } });
      const booking = await createCapacityControlledBookingInTransaction(tx, { classInstanceId: instance.id, memberId: member.id, actorUserId: actor.userId, actorOrganizationId: actor.organizationId, actorCanManageAllRecords: true, capacityMode: "reject", spotId: d.spotId, dropIn: { paymentSessionId: session.id, amount: expected, currencyCode } });
      await tx.payment.update({ where: { id: payment.id }, data: { paymentSessionId: session.id } });
      result = { bookingId: booking.bookingId, spotId: booking.spotId };
    }
    await tx.payment.update({ where: { id: payment.id }, data: { metadata: { reference: d.reference, requestHash, result } } });
    return { paymentId: payment.id, ...result, reused: false };
  });
}
