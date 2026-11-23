import { lockTransactionKey } from "./classCapacity";
import { spendCredit, restoreCredit } from "../lib/credits";
import { assertTrainingMember, assertTrainingTenant, assertTrainerAvailable, type TrainingActor } from "./trainingPolicy";
import { normalizeAppointmentWindow } from "./appointmentPolicy";
import { assertAppointmentReplayMatches, hashAppointmentRequest } from "./appointmentEvidence";
import { businessTimeZone } from "../lib/business-time-zone";
import { assertParticipationAllowed, lockParticipationPolicy } from "../lib/operational-policy";
import { assertInstructorQualifications } from "./trainerQualifications";
import { spotInService } from "../lib/spots";
import { guardKeystonePrismaResults } from "../lib/prisma-result";

const ACTIVE = ["pending_payment", "requested", "scheduled", "confirmed", "checked_in"];

export async function refreshAppointmentActor(tx: any, actor: TrainingActor): Promise<TrainingActor> {
  const user = await tx.user.findFirst({ where: { id: actor.userId, organizationId: actor.organizationId }, include: { role: true } });
  if (!user || (user.role && user.role.organizationId !== actor.organizationId)) throw new Error("Account or role no longer belongs to this studio");
  const role = user.role;
  return { ...actor, canManageAppointments: Boolean(role?.canManageAllRecords || role?.canManageAppointments), canManagePrograms: Boolean(role?.canManageAllRecords || role?.canManagePrograms), canManagePeople: Boolean(role?.canManageAllRecords || role?.canManagePeople), isInstructor: Boolean(role?.isInstructor) };
}

/** Scheduling and member locks match the class editor, booking and ledger writers. */
export async function createSessionAppointment(prisma: any, input: any, actor: TrainingActor, now = new Date()) {
  const key = String(input.idempotencyKey || "").trim();
  if (!key || key.length > 200) throw new Error("An idempotency key is required");
  const startTime = new Date(input.startTime);
  const partnerEmails = [...new Set((input.partnerEmails || []).map((e: any) => String(e).trim().toLowerCase()))].sort() as string[];
  if (partnerEmails.length > 2) throw new Error("At most two partners are allowed");
  const request = { sessionTypeId: input.sessionTypeId, memberId: input.memberId, instructorId: input.instructorId, spotId: input.spotId, startTime, partnerEmails };
  return guardKeystonePrismaResults(prisma).$transaction(async (tx: any) => {
    await lockParticipationPolicy(tx, actor.organizationId);
    await lockTransactionKey(tx, `studio-scheduling:${actor.organizationId}`);
    await lockTransactionKey(tx, `appointment-idempotency:${actor.organizationId}:${key}`);
    actor = await refreshAppointmentActor(tx, actor);
    const member = await tx.member.findUnique({ where: { id: input.memberId }, include: { user: { select: { id: true } } } });
    assertTrainingMember(member, actor);
    const replay = await tx.appointment.findFirst({ where: { organizationId: actor.organizationId, idempotencyKey: key } });
    if (replay) { assertAppointmentReplayMatches(replay, request); return { appointment: replay, reused: true }; }
    const [type, instructor, spot] = await Promise.all([
      tx.sessionType.findUnique({ where: { id: input.sessionTypeId } }),
      tx.instructor.findUnique({ where: { id: input.instructorId } }),
      tx.spot.findUnique({ where: { id: input.spotId }, include: { room: true } }),
    ]);
    assertTrainingTenant(type, actor, "Session type"); assertTrainingTenant(instructor, actor, "Instructor"); assertTrainingTenant(spot, actor, "Machine");
    if (!type.isActive || !instructor.isActive || !spot.room?.isActive || type.apparatus !== spot.apparatus || !spotInService(spot, startTime)) throw new Error("Session type, instructor or machine is unavailable");
    const location = await tx.location.findFirst({ where: { id: spot.room.locationId, organizationId: actor.organizationId, isActive: true } });
    if (!location) throw new Error("Location is closed");
    const window = normalizeAppointmentWindow(startTime, type.durationMinutes);
    if (startTime <= now || startTime.getTime() > now.getTime() + 366 * 86400000) throw new Error("Appointment must start within the next year");
    const amount = Number(type.prices?.[instructor.level || "standard"]);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 10000000) throw new Error("Session price is not configured for this instructor level");
    const participants = [member];
    for (const email of partnerEmails) {
      const partner = await tx.member.findFirst({ where: { organizationId: actor.organizationId, email: { equals: email, mode: "insensitive" }, status: "active" }, include: { user: { select: { id: true } } } });
      if (!partner || participants.some(p => p.id === partner.id)) throw new Error("Each partner must have their own active studio account");
      participants.push(partner);
    }
    if (participants.length !== type.capacity) throw new Error(`This session requires ${type.capacity} attendees`);
    for (const person of [...participants].sort((a,b) => a.id.localeCompare(b.id))) {
      await lockTransactionKey(tx, `member:${person.id}`);
      await assertParticipationAllowed(tx, actor.organizationId, person.id, startTime, location.id);
      if (await tx.fee.count({ where: { organizationId: actor.organizationId, memberId: person.id, status: "owed" } })) throw new Error("An attendee has a fee owed; settle it before booking");
    }
    assertInstructorQualifications(instructor, window.endTime);
    if (Array.isArray(instructor.apparatus) && !instructor.apparatus.includes(type.apparatus)) throw new Error("Instructor does not teach this apparatus");
    const availability = await tx.instructorAvailability.findMany({ where: { organizationId: actor.organizationId, instructorId: instructor.id, locationId: location.id }, take: 500 });
    if (availability.length >= 500) throw new Error("Instructor availability requires operator review");
    assertTrainerAvailable(availability, startTime, window.endTime, await businessTimeZone(tx, actor.organizationId));
    const resourceStartsAt = new Date(startTime.getTime() - (spot.room.setupBufferMinutes || 0) * 60000);
    const resourceEndsAt = new Date(window.endTime.getTime() + (spot.room.cleanupBufferMinutes || 0) * 60000);
    const overlaps = await tx.appointment.findMany({ where: { organizationId: actor.organizationId, status: { in: ACTIVE }, startTime: { lt: resourceEndsAt }, endTime: { gt: resourceStartsAt } }, include: { attendees: { select: { memberId: true } } }, take: 1000 });
    if (overlaps.length >= 1000) throw new Error("Appointment conflict window requires operator review");
    const ids = participants.map(p => p.id);
    if (overlaps.some((a: any) => a.instructorId === instructor.id || a.spotId === spot.id || (!a.spotId && a.resourceId === spot.roomId) || ids.includes(a.memberId) || a.attendees.some((p: any) => ids.includes(p.memberId)))) throw new Error("Instructor, machine or attendee already has an overlapping appointment");
    const buffered = await tx.appointment.count({ where: { organizationId: actor.organizationId, status: { in: ACTIVE }, OR: [{ instructorId: instructor.id }, { spotId: spot.id }], resourceStartsAt: { lt: resourceEndsAt }, resourceEndsAt: { gt: resourceStartsAt } } });
    if (buffered) throw new Error("Instructor or machine is held including setup/cleanup buffers");
    const classes = await tx.classInstance.findMany({ where: { organizationId: actor.organizationId, isCancelled: false, date: { gte: new Date(resourceStartsAt.getTime() - 86400000), lt: resourceEndsAt } }, include: { classSchedule: true }, take: 1000 });
    if (classes.length >= 1000) throw new Error("Class conflict window requires operator review");
    for (const c of classes) {
      const minutes = (v: string) => { const [h,m] = v.split(":").map(Number); return h * 60 + m; };
      const end = c.endsAt ? new Date(c.endsAt) : new Date(new Date(c.date).getTime() + (minutes(c.classSchedule.endTime) - minutes(c.classSchedule.startTime)) * 60000);
      if (end <= resourceStartsAt) continue;
      if ((c.instructorId || c.classSchedule.instructorId) === instructor.id || (c.resourceId || c.classSchedule.resourceId) === spot.roomId) throw new Error("Instructor or machine is allocated to a class");
      if (await tx.classBooking.count({ where: { classInstanceId: c.id, memberId: { in: ids }, status: "confirmed" } })) throw new Error("An attendee has an overlapping class booking");
    }
    const settings = await tx.studioSettings.findFirst({ where: { organizationId: actor.organizationId }, select: { currencyCode: true } });
    const appointment = await tx.appointment.create({ data: { organizationId: actor.organizationId, memberId: member.id, instructorId: instructor.id, locationId: location.id, resourceId: spot.roomId, spotId: spot.id, sessionTypeId: type.id, ...window, resourceStartsAt, resourceEndsAt, status: amount === 0 ? "confirmed" : "pending_payment", serviceName: type.name, priceAmount: amount, currencyCode: settings?.currencyCode || "USD", idempotencyKey: key, requestHash: hashAppointmentRequest(request) } });
    for (let i = 0; i < participants.length; i++) {
      const share = type.splitPayment ? Math.floor(amount / type.capacity) + (i < amount % type.capacity ? 1 : 0) : i === 0 ? amount : 0;
      await tx.appointmentAttendee.create({ data: { organizationId: actor.organizationId, appointmentId: appointment.id, memberId: participants[i].id, amount: share, status: share === 0 ? "settled" : "pending" } });
    }
    return { appointment, reused: false };
  });
}

/** A participant settles only their own share; a manager can record actual desk tender. */
export async function settleSessionShare(prisma: any, input: { attendeeId: string; method: string; reference?: string; idempotencyKey: string }, actor: TrainingActor) {
  if (!input.idempotencyKey || input.idempotencyKey.length > 200) throw new Error("A payment request key is required");
  return guardKeystonePrismaResults(prisma).$transaction(async (tx: any) => {
    await lockTransactionKey(tx, `studio-scheduling:${actor.organizationId}`);
    actor = await refreshAppointmentActor(tx, actor);
    const row = await tx.appointmentAttendee.findFirst({ where: { id: input.attendeeId, organizationId: actor.organizationId }, include: { member: { include: { user: { select: { id: true } } } }, appointment: { include: { sessionType: true } } } });
    if (!row) throw new Error("Appointment share not found");
    assertTrainingMember(row.member, actor);
    await lockTransactionKey(tx, `member:${row.memberId}`);
    const a = row.appointment;
    if (!["pending_payment", "confirmed"].includes(a.status) || new Date(a.startTime) <= new Date()) throw new Error("Appointment is no longer payable");
    if (row.status === "settled") return { appointmentId: a.id, status: a.status, reused: true };
    const openCard = await tx.paymentSession.findFirst({ where: { organizationId: actor.organizationId, idempotencyKey: `appointment-share:${row.id}`, status: { in: ["processing", "requires_action"] } } });
    if (openCard) throw new Error("A card checkout is open for this share; reconcile or expire it before paying another way");
    let paymentId: string | null = null, creditGrantId: string | null = null;
    if (input.method === "credit") {
      const grant = await spendCredit(tx, { organizationId: actor.organizationId, memberId: row.memberId, kind: a.sessionType.creditKind, at: new Date(a.endTime), appointmentId: a.id, locationId: a.locationId, eventKey: `appointment:${a.id}:${row.memberId}:debit` });
      creditGrantId = grant.id;
    } else {
      if (!actor.canManageAppointments || !["cash", "terminal", "bank_transfer"].includes(input.method)) throw new Error("Use your credits or ask the front desk to record a payment");
      if (!String(input.reference || "").trim()) throw new Error("A payment reference is required");
      const paymentIntentId = `appointment-desk:${actor.organizationId}:${input.idempotencyKey}`;
      if (await tx.payment.findFirst({ where: { organizationId: actor.organizationId, stripePaymentIntentId: paymentIntentId } })) throw new Error("Payment key was already used for another share");
      const payment = await tx.payment.create({ data: { organizationId: actor.organizationId, memberId: row.memberId, amount: row.amount, currencyCode: a.currencyCode, purpose: "appointment", method: input.method, status: "succeeded", stripePaymentIntentId: paymentIntentId, recordedById: actor.userId, metadata: { reference: input.reference, attendeeId: row.id, appointmentId: a.id } } });
      paymentId = payment.id;
    }
    await tx.appointmentAttendee.update({ where: { id: row.id }, data: { status: "settled", paymentId, creditGrantId } });
    const outstanding = await tx.appointmentAttendee.count({ where: { appointmentId: a.id, status: "pending" } });
    if (!outstanding) await tx.appointment.update({ where: { id: a.id }, data: { status: "confirmed" } });
    return { appointmentId: a.id, status: outstanding ? "pending_payment" : "confirmed", reused: false };
  });
}

export async function restoreSessionCredits(tx: any, appointment: any) {
  const attendees = await tx.appointmentAttendee.findMany({ where: { appointmentId: appointment.id, organizationId: appointment.organizationId } });
  for (const row of [...attendees].sort((a,b) => a.memberId.localeCompare(b.memberId))) {
    await lockTransactionKey(tx, `member:${row.memberId}`);
    await restoreCredit(tx, appointment.organizationId, `appointment:${appointment.id}:${row.memberId}:debit`, `appointment:${appointment.id}:${row.memberId}:restore`);
  }
}
