-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AppointmentStatusType" ADD VALUE 'requested';
ALTER TYPE "AppointmentStatusType" ADD VALUE 'pending_payment';
ALTER TYPE "AppointmentStatusType" ADD VALUE 'late_cancelled';

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "sessionType" TEXT,
ADD COLUMN     "spot" TEXT;

-- AlterTable
ALTER TABLE "Instructor" ADD COLUMN     "apparatus" JSONB DEFAULT '["reformer"]',
ADD COLUMN     "level" TEXT NOT NULL DEFAULT 'standard';

-- CreateTable
CREATE TABLE "SessionType" (
    "id" TEXT NOT NULL,
    "organization" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "durationMinutes" INTEGER NOT NULL DEFAULT 50,
    "apparatus" TEXT NOT NULL DEFAULT 'reformer',
    "prices" JSONB DEFAULT '{"standard":11000,"senior":13000,"master":16000}',
    "splitPayment" BOOLEAN NOT NULL DEFAULT false,
    "creditKind" TEXT NOT NULL DEFAULT 'private',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentAttendee" (
    "id" TEXT NOT NULL,
    "organization" TEXT NOT NULL,
    "appointment" TEXT NOT NULL,
    "member" TEXT NOT NULL,
    "amount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payment" TEXT,
    "creditGrant" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppointmentAttendee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SessionType_organization_idx" ON "SessionType"("organization");

-- CreateIndex
CREATE INDEX "AppointmentAttendee_organization_idx" ON "AppointmentAttendee"("organization");

-- CreateIndex
CREATE INDEX "AppointmentAttendee_appointment_idx" ON "AppointmentAttendee"("appointment");

-- CreateIndex
CREATE INDEX "AppointmentAttendee_member_idx" ON "AppointmentAttendee"("member");

-- CreateIndex
CREATE INDEX "AppointmentAttendee_payment_idx" ON "AppointmentAttendee"("payment");

-- CreateIndex
CREATE INDEX "AppointmentAttendee_creditGrant_idx" ON "AppointmentAttendee"("creditGrant");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentAttendee_appointment_member_key" ON "AppointmentAttendee"("appointment", "member");

-- CreateIndex
CREATE INDEX "Appointment_sessionType_idx" ON "Appointment"("sessionType");

-- CreateIndex
CREATE INDEX "Appointment_spot_idx" ON "Appointment"("spot");

-- AddForeignKey
ALTER TABLE "SessionType" ADD CONSTRAINT "SessionType_organization_fkey" FOREIGN KEY ("organization") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentAttendee" ADD CONSTRAINT "AppointmentAttendee_organization_fkey" FOREIGN KEY ("organization") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentAttendee" ADD CONSTRAINT "AppointmentAttendee_appointment_fkey" FOREIGN KEY ("appointment") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentAttendee" ADD CONSTRAINT "AppointmentAttendee_member_fkey" FOREIGN KEY ("member") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentAttendee" ADD CONSTRAINT "AppointmentAttendee_payment_fkey" FOREIGN KEY ("payment") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentAttendee" ADD CONSTRAINT "AppointmentAttendee_creditGrant_fkey" FOREIGN KEY ("creditGrant") REFERENCES "CreditGrant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_sessionType_fkey" FOREIGN KEY ("sessionType") REFERENCES "SessionType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_spot_fkey" FOREIGN KEY ("spot") REFERENCES "Spot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

