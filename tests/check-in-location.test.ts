import test from 'node:test';
import assert from 'node:assert/strict';
import { recordCapacityControlledMemberCheckIn } from '../features/keystone/mutations/studioLifecycle';

function fixture(previous: string | null | undefined, kiosk = false, closed = false) {
  const writes: unknown[] = [];
  const member = { id: 'member', status: 'active', organizationId: 'org', user: { id: 'user', membership: {
    id: 'plan', status: 'active', startDate: '2020-01-01', nextBillingDate: '2100-01-01',
  } } };
  const db: any = {
    $transaction: (fn: any) => fn(db), $queryRaw: async () => [{ locked: true }], $executeRaw: async () => 1,
    member: { findFirst: async () => member }, membershipBillingAttempt: { findFirst: async () => null },
    participationPolicy: { findFirst: async () => null }, operationsCase: { findFirst: async () => null },
    location: { findFirst: async () => ({ organizationId: 'org', isActive: !closed }) },
    checkIn: {
      findFirst: async ({ where }: any) => {
        assert.deepEqual(where, { memberId: member.id, organizationId: 'org', isGuest: false, checkOutTime: null });
        return previous === undefined ? null : { id: 'open', locationId: previous };
      },
      create: async ({ data }: any) => { writes.push(data); return { ...data, id: 'new' }; },
    },
  };
  return { writes, enter: (locationId: string | null) => recordCapacityControlledMemberCheckIn(db, {
    actor: { userId: 'actor', organizationId: 'org', canManageAllRecords: false, trustedKiosk: kiosk, canManageCheckIns: !kiosk },
    memberId: member.id, method: kiosk ? 'qr_code' : 'manual', locationId,
  }) };
}

for (const kiosk of [false, true]) {
  const channel = kiosk ? 'kiosk' : 'desk';
  for (const prior of ['west', null]) test(channel + ': never report check-in at east for an open visit at ' + prior, async () => {
    const f = fixture(prior, kiosk);
    await assert.rejects(f.enter('east'), /open visit/);
    assert.equal(f.writes.length, 0);
  });
  test(channel + ': same site reuses the open visit', async () => {
    const f = fixture('east', kiosk);
    const result = await f.enter('east');
    assert.equal(result.reused, true); assert.equal(result.checkIn.id, 'open'); assert.equal(f.writes.length, 0);
  });
  test(channel + ': no requested site preserves existing reuse', async () => {
    const f = fixture('west', kiosk);
    assert.equal((await f.enter(null)).checkIn.id, 'open'); assert.equal(f.writes.length, 0);
  });
  test(channel + ': first visit records requested site once', async () => {
    const f = fixture(undefined, kiosk);
    const result = await f.enter('east');
    assert.equal(result.reused, false); assert.equal(result.checkIn.locationId, 'east'); assert.equal(f.writes.length, 1);
  });
  test(channel + ': inactive location still refused before reuse', async () => {
    const f = fixture('east', kiosk, true);
    await assert.rejects(f.enter('east'), /not active/); assert.equal(f.writes.length, 0);
  });
}
