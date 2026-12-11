import test, { after } from "node:test";
import assert from "node:assert/strict";
import { studio, as, gql } from "./fixtures";
import { skipDb, disconnect } from "./harness";

after(disconnect);

test("Marlowe onboarding creates its apparatus catalogue and no client or financial records", { skip: skipDb }, async () => {
  const s = await studio();
  const owner = await s.prisma.user.findUnique({ where: { id: s.owner.id } });
  await s.prisma.role.update({ where: { id: owner!.roleId! }, data: { canManageOnboarding: true, canCreateRecords: true, canManagePeople: true } });
  const ctx = await as(s, s.owner);
  const before = await s.prisma.member.count({ where: { organizationId: s.org.id } });
  await gql(ctx, `mutation { runDeterministicOnboarding(template: "full") { success } }`);
  assert.equal(await s.prisma.member.count({ where: { organizationId: s.org.id } }), before);
  assert.equal(await s.prisma.payment.count({ where: { organizationId: s.org.id } }), 0);
  assert.equal(await s.prisma.classBooking.count({ where: { organizationId: s.org.id } }), 0);
  assert.equal(await s.prisma.spot.count({ where: { organizationId: s.org.id } }), 34);
  assert.equal(await s.prisma.sessionType.count({ where: { organizationId: s.org.id } }), 3);
  assert.equal(await s.prisma.classPack.count({ where: { organizationId: s.org.id } }), 5);
  assert.equal(await s.prisma.payRate.count({ where: { organizationId: s.org.id } }), 6);
});
