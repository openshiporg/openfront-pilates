import { list } from "@keystone-6/core";
import { denyAll } from "@keystone-6/core/access";
import { checkbox, integer, json, relationship, select, text } from "@keystone-6/core/fields";
import { permissions } from "../access";
import { tenantFilter } from "../access/tenantPolicy";
import { requiredRelationshipDb, validateTenantOwnership } from "./tenantRelationships";
import { trackingFields } from "./trackingFields";

export const SessionType = list({
  access: {
    operation: { query: () => true, create: permissions.canManageAllRecords, update: permissions.canManageAllRecords, delete: denyAll },
    filter: { query: ({ session }: any) => session?.data?.role?.canManageAllRecords ? tenantFilter({ session }) : { isActive: { equals: true } }, update: tenantFilter },
  },
  hooks: { validateInput: validateTenantOwnership([]) },
  fields: {
    organization: relationship({ ref: "Organization", db: { extendPrismaSchema: requiredRelationshipDb("organization") } }),
    name: text({ validation: { isRequired: true } }),
    description: text({ ui: { displayMode: "textarea" } }),
    capacity: integer({ defaultValue: 1, validation: { isRequired: true, min: 1, max: 3 } }),
    durationMinutes: integer({ defaultValue: 50, validation: { isRequired: true, min: 15, max: 480 } }),
    apparatus: select({ type: "string", options: ["reformer", "tower", "chair", "cadillac", "barrel", "mat", "other"], defaultValue: "reformer", validation: { isRequired: true } }),
    // Total session prices, not per-person prices. Split shares add up to this exact amount.
    prices: json({ defaultValue: { standard: 11000, senior: 13000, master: 16000 } }),
    splitPayment: checkbox({ defaultValue: false }),
    creditKind: select({ type: "string", options: ["private", "duet"], defaultValue: "private", validation: { isRequired: true } }),
    isActive: checkbox({ defaultValue: true }),
    ...trackingFields,
  },
});

export const AppointmentAttendee = list({
  db: { extendPrismaSchema: (schema) => schema.replace(/\n}$/, '\n  @@unique([appointmentId, memberId])\n}') },
  access: {
    operation: { query: ({ session }) => Boolean(session), create: denyAll, update: denyAll, delete: denyAll },
    filter: { query: ({ session }: any) => tenantFilter({ session }, session?.data?.role?.canManageAllRecords || session?.data?.role?.canManageAppointments ? undefined : { member: { user: { id: { equals: session?.itemId } } } }) },
  },
  fields: {
    organization: relationship({ ref: "Organization", db: { extendPrismaSchema: requiredRelationshipDb("organization") } }),
    appointment: relationship({ ref: "Appointment.attendees", db: { extendPrismaSchema: requiredRelationshipDb("appointment") } }),
    member: relationship({ ref: "Member", db: { extendPrismaSchema: requiredRelationshipDb("member") } }),
    amount: integer({ defaultValue: 0, validation: { isRequired: true, min: 0 } }),
    status: select({ type: "string", options: ["pending", "settled", "refunded", "cancelled"], defaultValue: "pending", validation: { isRequired: true } }),
    payment: relationship({ ref: "Payment" }),
    creditGrant: relationship({ ref: "CreditGrant" }),
    ...trackingFields,
  },
});
