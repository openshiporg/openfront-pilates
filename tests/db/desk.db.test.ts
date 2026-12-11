import test, { after } from "node:test";
import assert from "node:assert/strict";
import { studio, client, as, gql } from "./fixtures";
import { skipDb, disconnect, uid } from "./harness";

after(disconnect);

test("desk sales without Stripe: real receipt grants pack, books a machine and opens a paid membership period once", { skip: skipDb }, async () => {
  const s = await studio(), a = await client(s), b = await client(s), c = await client(s);
  await s.prisma.membership.deleteMany({ where: { organizationId: s.org.id } });
  const staff = await as(s, s.owner), ctx = await as(s, a.user);
  const pack = await s.prisma.classPack.create({ data: { organizationId: s.org.id, name: "Five", quantity: 5, price: 18500, validDays: 60 } });
  const sell = `mutation($d: JSON!) { sellAtDesk(data: $d) }`;
  const d = { purpose: "pack", memberId: a.member.id, classPackId: pack.id, receivedAmount: 18500, method: "bank_transfer", reference: "Bank receipt 100", idempotencyKey: uid("desk") };
  await assert.rejects(gql(ctx, sell, { d }), /permission/);
  const first = (await gql(staff, sell, { d })).sellAtDesk;
  assert.equal((await s.prisma.creditGrant.findUnique({ where: { id: first.grantId } }))!.remaining, 5);
  assert.equal((await gql(staff, sell, { d })).sellAtDesk.reused, true);
  await assert.rejects(gql(staff, sell, { d: { ...d, receivedAmount: 18000 } }), /different details/);
  const drop = (await gql(staff, sell, { d: { purpose: "drop_in", memberId: b.member.id, classInstanceId: s.instance.id, spotId: s.spots[0].id, receivedAmount: 2500, method: "terminal", reference: "Terminal 101", idempotencyKey: uid("desk") } })).sellAtDesk;
  assert.equal((await s.prisma.classBooking.findUnique({ where: { id: drop.bookingId } }))!.spotId, s.spots[0].id);
  const membership = (await gql(staff, sell, { d: { purpose: "membership", memberId: c.member.id, membershipTierId: c.tier.id, receivedAmount: 13900, method: "cash", reference: "Receipt 102", idempotencyKey: uid("desk") } })).sellAtDesk;
  assert.equal((await s.prisma.membership.findUnique({ where: { id: membership.membershipId } }))!.status, "active");
  assert.equal(await s.prisma.creditGrant.count({ where: { membershipId: membership.membershipId } }), 1);

  // Desk money never went through the card provider: the refund is recorded once, and a desk-sold membership can be ended.
  const refund = `mutation($p: ID!, $a: Int, $k: String!) { refundPayment(paymentId: $p, amount: $a, reason: "Client moved away", idempotencyKey: $k) { id status refundAmount } }`;
  const key = uid("desk-refund");
  await assert.rejects(gql(ctx, refund, { p: first.paymentId, a: 5000, k: key }), /permission/);
  assert.deepEqual({ ...(await gql(staff, refund, { p: first.paymentId, a: 5000, k: key })).refundPayment }, { id: first.paymentId, status: "succeeded", refundAmount: 5000 });
  assert.equal((await gql(staff, refund, { p: first.paymentId, a: 5000, k: key })).refundPayment.refundAmount, 5000);
  await assert.rejects(gql(staff, refund, { p: first.paymentId, a: 13501, k: uid("desk-refund") }), /within the payment total/);
  assert.deepEqual({ ...(await gql(staff, refund, { p: first.paymentId, a: null, k: uid("desk-refund") })).refundPayment }, { id: first.paymentId, status: "refunded", refundAmount: 18500 });
  // The full refund takes back the unused credits; the partial one before it did not.
  assert.equal((await s.prisma.creditGrant.findFirst({ where: { paymentId: first.paymentId } })).remaining, 0);
  assert.equal(await s.prisma.creditEntry.count({ where: { eventKey: { startsWith: `refund:${first.paymentId}:` } } }), 1);
  assert.equal(await s.prisma.refundAttempt.count({ where: { paymentId: first.paymentId, status: "succeeded" } }), 2);
  await gql(staff, `mutation($m: ID!, $k: String!) { cancelMembershipNow(membershipId: $m, reason: "Moved away", idempotencyKey: $k) { message } }`, { m: membership.membershipId, k: uid("desk-cancel") });
  assert.equal((await s.prisma.membership.findUnique({ where: { id: membership.membershipId } }))!.status, "cancelled");
});
