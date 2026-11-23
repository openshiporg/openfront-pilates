import type { Context } from ".keystone/types";
import { packAdapter } from "./packs";
import { publicAppUrl } from "../lib/internal-origin";
import { trainingActorFromContext } from "./appointment";
import { guardKeystonePrismaResults } from "../lib/prisma-result";
import { lockTransactionKey } from "./classCapacity";

export const APPOINTMENT_SOURCE = "openfront-pilates-appointment";

export async function startAppointmentCheckout(_r: unknown, { attendeeId }: { attendeeId: string }, ctx: Context) {
  const actor = trainingActorFromContext(ctx);
  const db = guardKeystonePrismaResults(ctx.prisma as any);
  const row = await db.appointmentAttendee.findFirst({ where: { id: attendeeId, organizationId: actor.organizationId, member: { userId: actor.userId } }, include: { appointment: true, member: { select: { email: true } } } });
  if (!row || row.status !== "pending" || row.appointment.status !== "pending_payment" || new Date(row.appointment.startTime) <= new Date()) throw new Error("Payable appointment share not found");
  if (row.amount < 50) throw new Error("This share is payable at the front desk");
  const { adapter, provider } = await packAdapter(ctx, actor.organizationId, "charge");
  const key = `appointment-share:${row.id}`;
  const local = await db.$transaction(async (tx: any) => {
    await lockTransactionKey(tx, key);
    const existing = await tx.paymentSession.findFirst({ where: { organizationId: actor.organizationId, idempotencyKey: key } });
    if (existing) return existing;
    return tx.paymentSession.create({ data: { organizationId: actor.organizationId, userId: actor.userId, paymentProviderId: provider.id, billingCycle: "appointment", idempotencyKey: key, status: "processing", amount: row.amount, currencyCode: row.appointment.currencyCode, data: { attendeeId: row.id, appointmentId: row.appointment.id } } });
  });
  if (local.checkoutUrl) return { checkoutUrl: local.checkoutUrl, id: local.id };
  const checkout = await adapter.createCounterCheckout({ amount: local.amount, currencyCode: local.currencyCode, description: row.appointment.serviceName, customerEmail: row.member.email, idempotencyKey: key, metadata: { source: APPOINTMENT_SOURCE, organizationId: actor.organizationId, paymentSessionId: local.id, attendeeId: row.id }, successUrl: `${publicAppUrl("/order/confirmed?kind=appointment")}&session_id={CHECKOUT_SESSION_ID}`, cancelUrl: publicAppUrl("/account/privates"), expiresAt: new Date(new Date(local.createdAt).getTime() + 31 * 60000) });
  await db.paymentSession.update({ where: { id: local.id }, data: { status: "requires_action", providerSessionId: checkout.providerSessionId, checkoutUrl: checkout.checkoutUrl, expiresAt: checkout.expiresAt ? new Date(checkout.expiresAt) : null } });
  return { id: local.id, checkoutUrl: checkout.checkoutUrl };
}

/** Both verified webhook and account return use the same exact-amount fulfilment. */
export async function fulfillAppointmentCheckout(ctx: Context, organizationId: string, providerSessionId: string, verified?: { session: any; providerId: string }) {
  const db = guardKeystonePrismaResults(ctx.prisma as any);
  const local = await db.paymentSession.findFirst({ where: { organizationId, providerSessionId, billingCycle: "appointment" } });
  if (!local) throw new Error("Appointment checkout not found");
  const bound = verified || await packAdapter(ctx, organizationId, "reconcile").then(async ({ adapter, provider }) => ({ session: await adapter.retrieveCounterCheckout(providerSessionId), providerId: provider.id }));
  if (!bound) throw new Error("Payment provider reconciliation unavailable");
  const s = bound.session;
  if (s.id !== providerSessionId || s.metadata?.source !== APPOINTMENT_SOURCE || s.metadata?.organizationId !== organizationId || s.metadata?.paymentSessionId !== local.id || s.amount_total !== local.amount || String(s.currency).toUpperCase() !== local.currencyCode.toUpperCase()) throw new Error("Appointment checkout does not match the expected share");
  if (s.status !== "complete" || s.payment_status !== "paid") return { status: s.status === "expired" ? "expired" : "pending" };
  const intent = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
  if (!intent) throw new Error("Paid checkout has no payment reference");
  return db.$transaction(async (tx: any) => {
    await lockTransactionKey(tx, `studio-scheduling:${organizationId}`);
    const current = await tx.paymentSession.findUnique({ where: { id: local.id } });
    if (current.status === "completed") return { status: "settled", reused: true };
    const row = await tx.appointmentAttendee.findFirst({ where: { id: local.data.attendeeId, organizationId }, include: { appointment: true } });
    if (!row) throw new Error("Appointment share no longer exists");
    const payable = row.status === "pending" && row.appointment.status === "pending_payment";
    const payment = await tx.payment.create({ data: { organizationId, memberId: row.memberId, paymentProviderId: bound.providerId, paymentSessionId: local.id, stripePaymentIntentId: intent, purpose: "appointment", method: "stripe", status: "succeeded", amount: local.amount, currencyCode: local.currencyCode, description: row.appointment.serviceName, metadata: { appointmentId: row.appointmentId, attendeeId: row.id, needsRefund: !payable } } });
    if (payable) {
      await tx.appointmentAttendee.update({ where: { id: row.id }, data: { status: "settled", paymentId: payment.id } });
      if (!await tx.appointmentAttendee.count({ where: { appointmentId: row.appointmentId, status: "pending" } })) await tx.appointment.update({ where: { id: row.appointmentId }, data: { status: "confirmed" } });
    }
    await tx.paymentSession.update({ where: { id: local.id }, data: { status: "completed", completedAt: new Date(), data: { ...local.data, paymentId: payment.id, needsRefund: !payable } } });
    return { status: payable ? "settled" : "refund_required", paymentId: payment.id, reused: false };
  });
}

export async function completeAppointmentCheckout(_r: unknown, { providerSessionId }: { providerSessionId: string }, ctx: Context) {
  const actor = trainingActorFromContext(ctx);
  const db = guardKeystonePrismaResults(ctx.prisma as any);
  if (!await db.paymentSession.findFirst({ where: { organizationId: actor.organizationId, userId: actor.userId, providerSessionId, billingCycle: "appointment" } })) throw new Error("Checkout not found for your account");
  return fulfillAppointmentCheckout(ctx, actor.organizationId, providerSessionId);
}
