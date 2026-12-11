import { mergeSchemas } from "@graphql-tools/schema";
import type { GraphQLSchema } from 'graphql';
import redirectToInit from "./redirectToInit";
import { getBillingStats, getBillingWorkspace } from "../queries/billing";
import { getMemberCheckInCode, getMemberProfile, getMyUpcomingBookingPage, updateMemberProfile } from "../queries/memberExperience";
import { changeMemberPassword } from "../lib/password-proof";
import { confirmEmailChange, requestEmailChange } from "./accountIdentity";
import { getSchedulingWorkspace } from "../queries/scheduling";
import { getInstructorAccount, getRosterDetail, getRosterSessions } from "../queries/rosters";
import { getFrontDeskWorkspace } from "../queries/checkIn";
import { getReportsDashboard } from "../queries/reports";
import {
  getPublicStudioClassInstance,
  getPublicStudioClassInstances,
  getPublicStudioClassType,
  getPublicStudioClassTypes,
  getPublicStudioInstructor,
  getPublicStudioInstructors,
  getPublicStudioMembershipTier,
  getPublicStudioMembershipTiers,
  getPublicStudioSchedule,
  getPublicStudioSchedules,
  getPublicStudioSettings,
  configuredStorefrontOrganization,
} from "../queries/publicStudio";
import {
  checkClassAvailability,
  bookClass,
  promoteFromWaitlist,
} from "./classBooking";
import {
  createStripeSetupIntent,
  cancelMembership,
  cancelMembershipNow,
  freezeMembership,
  unfreezeMembership,
  changeMembershipTier,
  getStripeBillingPortal,
  markPaymentRecoveryContacted,
} from "./stripeSubscription";
import {
  initiateMembershipCheckout,
  completeMembershipCheckout,
  refundPayment,
} from "./paymentLifecycle";
import { studioSettingsEditor, publishStudioParticipationTerms, upsertStudioSettings } from "./studioSettingsLifecycle";
import {
  cancelClassBooking,
  cancelClassInstance,
  checkOutMember,
  markClassAttendance,
  undoClassAttendance,
  cancelPastClassBooking,
  recordMemberCheckIn,
} from "./studioLifecycleResolvers";
import { runDeterministicOnboarding } from "./deterministicOnboarding";
import { registerMember } from "./memberRegistration";
import { inviteMember } from "./memberInvitation";
import { setMemberAccountStatus } from "./memberAccount";
import { transitionOnboardingStatus } from "./onboardingStatus";
import {
  generateUpcomingClassInstances,
  updateClassInstanceCapacity,
  updateClassScheduleCapacity,
  saveStudioClassSchedule,
  deleteStudioClassSchedule,
  saveStudioClassInstance,
  reconcileStudioEntitlements,
  updateRoom,
} from "./scheduling";
import {
  authorizeKioskSession,
  kioskRecordGuestCheckIn,
  kioskRecordMemberCheckIn,
  kioskSearchMembers,
} from "./kiosk";
import { bookDiscoveryClass, getDiscoveryClassCalendar, getDiscoveryClasses } from "./discovery";
import { submitContactForm } from "./contact";
import { replayPaymentEvent } from './paymentWebhook';
import { operationsWorkspace, participationWorkspace, runOperationsCommand, exportOperatingData } from './operations';
import { refreshMyEntitlement } from './memberEntitlement';
import { trainingWorkspaceTypeDefs, getTrainingWorkspace, recordTrainingPackage, refundTrainingPackage, saveInstructorAvailability } from './trainingWorkspace';
import { bookAppointment, transitionAppointment, rescheduleAppointment, settleAppointmentShare } from './appointment';
import { importMemberContacts } from './portableData';
import { retailTypeDefs, retailWorkspace, retailSaleItems, saveRetailItem, quoteRetailSale, sellRetail, returnRetail, closeRetail } from './retailLifecycle';
import { counterPaymentTypeDefs, reconcileCounterPayment } from './counterPayments';
import { completeDropInCheckout, dropInTypeDefs, startDropInCheckout } from './dropIn';
import { payrollTypeDefs, payrollWorkspace, exportPayrollRun, savePayRate, addPayLine, openPayrollRun, lockPayrollRun, markPayrollPaid } from './payroll';
import { feeTypeDefs, quoteCancellation, payFee, waiveFee, refundFee, closeClass, reopenClass } from './fees';
import { packTypeDefs, startPackCheckout, completePackCheckout, myCredits, adjustCredits } from './packs';
import { startAppointmentCheckout, completeAppointmentCheckout } from './appointmentCheckout';
import { sellAtDesk } from './deskSales';
import { roomTypeDefs, classAvailability, roomsWorkspace, joinWaitlist, leaveWaitlist, changeBookingSpot, saveRoomLayout, setSpotOutOfService, promoteWaitlistBooking } from './rooms';
import { confirmGiftCardOrder, giftCardOptions, giftCardTypeDefs, giftCardsWorkspace, lookupGiftCard, redeemGiftCard, refundGiftCard, startGiftCardCheckout } from './giftCards';
import { beginStaffIntent, getMyPendingStaffIntents, getStaffIntent, settleStaffIntent, staffIntentTypeDefs } from './staffIntents';
import { coachProfileTypeDefs, createCoachProfile, eligibleCoachAccounts } from './coachProfiles';

const graphql = String.raw;

export function extendGraphqlSchema(baseSchema: GraphQLSchema) {
  return mergeSchemas({
    schemas: [baseSchema],
    typeDefs: [graphql`
      type Query {
        studioSettingsEditor: JSON!
        operationsWorkspace(caseAfterId: ID, noticeSkip: Int, eventSkip: Int, resourceSkip: Int, credentialScope: String, credentialSkip: Int, memberQuery: String): JSON!
        participationWorkspace(evidenceAfterId: ID): JSON!
        exportOperatingData(kind: String!, from: String!, to: String!): JSON!
        redirectToInit: Boolean
        checkClassAvailability(classInstanceId: ID!): ClassAvailabilityResult!
        getBillingStats: BillingStats!
        billingWorkspace(q: String, recoverySkip: Int, failedSkip: Int, planSkip: Int, refundSkip: Int, tierQuery: String, tierSkip: Int, pinnedTierId: ID): JSON!
        memberProfile: MemberProfileProjection!
        memberCheckInCode: MemberCheckInCode!
        myUpcomingBookingPage(status: String!, skip: Int = 0, take: Int = 20, before: DateTime): JSON!
        schedulingWorkspace(start: DateTime!, end: DateTime!, userId: ID): JSON!
        instructorAccount: JSON
        rosterSessions(q: String, state: String, from: String, to: String, sort: String, skip: Int): JSON!
        rosterDetail(classInstanceId: ID!, confirmedSkip: Int, waitlistSkip: Int, otherSkip: Int): JSON
        frontDeskWorkspace(query: String, visitQuery: String, visitLocationId: ID, visitOrder: String, visitSkip: Int): JSON!
        reportsDashboard: JSON!
        kioskSearchMembers(query: String!, organizationId: ID!, credential: String!): [KioskSearchMember!]!
        discoveryClasses(
          credential: String!
          partner: String
          from: String
          to: String
          dayOfWeek: String
          locationId: ID
          locationName: String
          limit: Int
          skip: Int
        ): JSON!
        discoveryClassCalendar(credential: String!, partner: String, from: String, to: String, locationId: ID): String!

        publicStudioSettings: PublicStudioSettings
        storefrontOrganization: ID
        publicStudioClassTypes(limit: Int = 50, skip: Int = 0, after: ID, q: String, difficulty: String, duration: String): [PublicStudioClassType!]!
        publicStudioClassType(id: ID!): PublicStudioClassType
        publicStudioSchedules(dayOfWeek: String, instructorId: ID, limit: Int = 50): [PublicStudioSchedule!]!
        publicStudioSchedule(id: ID!): PublicStudioSchedule
        publicStudioClassInstances(
          from: DateTime
          to: DateTime
          scheduleId: ID
          instructorId: ID
          classTypeId: ID
          locationId: ID
          search: String
          skip: Int = 0
          limit: Int = 50
        ): [PublicStudioClassInstance!]!
        publicStudioClassInstance(id: ID!): PublicStudioClassInstance
        publicStudioInstructors(limit: Int = 50, skip: Int = 0, after: ID): [PublicStudioInstructor!]!
        publicStudioInstructor(id: ID!): PublicStudioInstructor
        publicStudioMembershipTiers(limit: Int = 50, skip: Int = 0, after: ID): [PublicStudioMembershipTier!]!
        publicStudioMembershipTier(id: ID!): PublicStudioMembershipTier
      }

      type PublicStudioSettings {
        id: ID!
        salesOpen: Boolean!
        name: String!
        tagline: String
        logoIcon: String
        logoColor: String!
        brandHue: Int!
        description: String
        address: String
        phone: String
        email: String
        currencyCode: String
        dropInPrice: Int!
        lateCancelHours: Int!
        locale: String
        timezone: String
        countryCode: String
        hours: JSON
        heroEyebrow: String
        heroHeadline: String
        heroSubheadline: String
        heroImagePath: String
        heroPrimaryCtaLabel: String
        heroPrimaryCtaHref: String
        heroSecondaryCtaLabel: String
        heroSecondaryCtaHref: String
        promoBanner: String
        footerTagline: String
        copyrightName: String
        facilityHeadline: String
        facilityDescription: String
        facilityHighlights: JSON
        heroStats: JSON
        contactTopics: JSON
        participationTerms: JSON
      }

      type PublicStudioClassType {
        id: ID!
        name: String!
        description: String
        difficulty: String!
        duration: Int!
        caloriesBurn: Int
        equipmentNeeded: [String!]!
      }

      type PublicStudioInstructor {
        id: ID!
        name: String!
        bio: String
        specialties: [String!]!
        certifications: [String!]!
        imagePath: String
      }

      type PublicStudioSchedule {
        id: ID!
        name: String!
        description: String
        dayOfWeek: String!
        startTime: String!
        endTime: String!
        maxCapacity: Int!
        classType: PublicStudioClassType
        instructor: PublicStudioInstructor
      }

      type PublicStudioAvailability {
        maxCapacity: Int!
        confirmedBookings: Int!
        waitlistCount: Int!
        spotsRemaining: Int!
        state: String!
      }

      type PublicStudioLocation {
        id: ID!
        name: String!
        address: String
      }

      type PublicStudioClassInstance {
        id: ID!
        startsAt: String!
        schedule: PublicStudioSchedule
        instructor: PublicStudioInstructor
        location: PublicStudioLocation
        availability: PublicStudioAvailability!
      }

      type PublicStudioMembershipTier {
        id: ID!
        name: String!
        description: String
        monthlyPrice: Float!
        annualPrice: Float!
        classCreditsPerMonth: Int!
        guestPasses: Int!
        personalTrainingSessions: Int!
        freezeAllowed: Boolean!
        contractLength: Int!
        features: [String!]!
        monthlyCheckoutAvailable: Boolean!
        annualCheckoutAvailable: Boolean!
      }

      type Mutation {
        updateRoomAllocation(id: ID!, data: JSON!): JSON!
        importMemberContacts(source: String!, rows: JSON!, dryRun: Boolean): JSON!
        reconcileStudioEntitlements(afterId: ID, limit: Int): JSON!
        refreshMyEntitlement: JSON!
        saveStudioClassSchedule(id: ID, data: JSON!): ClassSchedule
        deleteStudioClassSchedule(id: ID!, dryRun: Boolean): JSON!
        saveStudioClassInstance(id: ID, data: JSON!): ClassInstance
        replayPaymentEvent(eventId: ID!): JSON!
        runOperationsCommand(command: String!, data: JSON!): JSON!
        bookClass(classInstanceId: ID!, spotId: ID, memberId: ID, idempotencyKey: String): BookClassResult!
        promoteFromWaitlist(classInstanceId: ID!): PromoteResult!
        cancelClassBooking(bookingId: ID!): BookingCancellationResult!
        cancelClassInstance(classInstanceId: ID!, reason: String!): ClassInstanceCancellationResult!
        markClassAttendance(
          bookingId: ID!
          outcome: String!
          minutesLate: Int
          notes: String
        ): AttendanceRecord!
        undoClassAttendance(bookingId: ID!): JSON!
        cancelPastClassBooking(bookingId: ID!, reason: String!): JSON!
        recordMemberCheckIn(memberId: ID!, locationId: ID, method: String!): CheckInTransitionResult!
        checkOutMember(checkInId: ID!): CheckInTransitionResult!
        upsertStudioSettings(data: StudioSettingsUpdateInput!, expectedUpdatedAt: String): StudioSettings!
        publishStudioParticipationTerms(text: String!, expectedPolicyId: ID): JSON
        runDeterministicOnboarding(template: String!, data: JSON): OnboardingRunResult!
        registerMember(data: RegisterMemberInput!): User
        inviteMember(data: InviteMemberInput!): InviteMemberResult!
        setMemberAccountStatus(memberId: ID!, status: String!): Member!
        updateMemberProfile(data: MemberProfileUpdateInput!): MemberProfileProjection!
        changeMemberPassword(currentPassword: String!, newPassword: String!, confirmPassword: String!): Boolean!
        requestEmailChange(newEmail: String!, currentPassword: String!, surface: String): EmailChangeRequest!
        confirmEmailChange(token: String!): Boolean!
        transitionOnboardingStatus(status: String!): User!
        generateUpcomingClassInstances(weeks: Int!): SchedulingGenerationResult!
        updateClassScheduleCapacity(classScheduleId: ID!, maxCapacity: Int!): ClassSchedule!
        updateClassInstanceCapacity(classInstanceId: ID!, maxCapacity: Int): ClassInstance!
        authorizeKioskSession(credential: String!, organizationId: ID!): Boolean!
        kioskRecordMemberCheckIn(
          memberId: String
          qrCode: String
          locationId: String
          organizationId: ID!
          credential: String!
        ): KioskMemberCheckInResult!
        kioskRecordGuestCheckIn(
          name: String!
          phone: String
          hostMember: String
          idempotencyKey: String!
          organizationId: ID!
          credential: String!
        ): KioskGuestCheckInResult!
        submitContactForm(data: ContactFormInput!): Boolean!
        discoveryBookClass(
          credential: String!
          partner: String
          classInstanceId: ID!
          memberId: ID
          memberEmail: String
        ): JSON!
        # Stripe subscription mutations
        initiateMembershipCheckout(tierId: ID!, billingCycle: String!): MembershipCheckoutResult!
        completeMembershipCheckout(providerSessionId: String!): MembershipCheckoutCompletionResult!

        refundPayment(paymentId: ID!, amount: Int, reason: String, idempotencyKey: String!): Payment!

        createStripeSetupIntent(userId: ID!): SetupIntentResult!

        cancelMembership(membershipId: ID!, reason: String, idempotencyKey: String!): MembershipActionResult!

        cancelMembershipNow(membershipId: ID!, reason: String, idempotencyKey: String!): MembershipActionResult!

        freezeMembership(
          membershipId: ID!
          endDate: String!
          idempotencyKey: String!
        ): MembershipActionResult!

        unfreezeMembership(membershipId: ID!, idempotencyKey: String!): MembershipActionResult!

        changeMembershipTier(
          membershipId: ID!
          newTierId: ID!
          idempotencyKey: String!
        ): MembershipActionResult!

        markPaymentRecoveryContacted(membershipId: ID!): Membership!
        getStripeBillingPortal(userId: ID!, returnUrl: String!): BillingPortalResult!
      }

      type ClassAvailabilityResult {
        available: Boolean!
        spotsRemaining: Int!
        waitlistPosition: Int
        reason: String
      }

      type BookClassResult {
        bookingId: ID!
        status: String!
        spot: BookedSpot
        waitlistPosition: Int
        booking: ClassBooking
        creditsRemaining: Int!
      }

      type PromoteResult {
        promoted: Boolean!
        booking: ClassBooking
        message: String!
      }

      type BookingCancellationResult {
        booking: ClassBooking!
        promoted: Boolean!
        message: String!
      }

      type CheckInTransitionResult {
        checkIn: CheckIn!
        reused: Boolean!
      }

      type ClassInstanceCancellationResult {
        classInstanceId: ID!
        cancelledBookings: Int!
        refundedCredits: Int!
        reused: Boolean!
      }

      type MemberProfileTier {
        id: ID!
        name: String!
        monthlyPrice: Float!
      }

      type MemberProfileProjection {
        id: ID!
        name: String!
        email: String!
        phone: String
        dateOfBirth: String
        joinDate: String!
        status: String!
        emergencyContactName: String
        emergencyContactPhone: String
        healthNotes: JSON
        profilePhotoUrl: String
        membershipTier: MemberProfileTier
        membershipLengthDays: Int!
        attendanceRate: Float!
        lastCheckIn: String
        updatedAt: String
      }

      input MemberProfileUpdateInput {
        name: String
        email: String
        expectedUpdatedAt: String
        phone: String
        dateOfBirth: String
        emergencyContactName: String
        emergencyContactPhone: String
        healthNotes: JSON
      }

      type MemberCheckInCode {
        qrDataUrl: String
        expiresIn: Int!
        error: String
      }

      input InviteMemberInput {
        name: String!
        email: String!
        phone: String
      }

      type EmailChangeRequest {
        pendingEmail: String!
        mail: String!
      }

      type InviteMemberResult {
        userId: ID!
        memberId: ID!
        email: String!
        created: Boolean!
      }

      type SchedulingGenerationResult {
        success: Boolean!
        createdCount: Int!
        skippedNonexistent: Int!
      }

      type KioskSearchMember {
        id: ID!
        name: String!
        email: String!
        phone: String!
        status: String!
        membershipTier: String
        membershipStatus: String
        classCreditsRemaining: Int
      }

      type KioskMemberCheckInResult {
        success: Boolean!
        error: String
        checkInId: ID
        memberName: String
        membershipTier: String
        checkInTime: String
        reused: Boolean
        classCreditsRemaining: Int
      }

      type KioskGuestCheckInResult {
        success: Boolean!
        checkInId: ID!
        guestName: String!
        checkInTime: String!
      }

      # Stripe subscription types
      type MembershipCheckoutCompletionResult {
        membershipId: String!
        paymentProviderId: ID!
        paymentSessionId: ID!
        subscriptionId: String!
        tierName: String!
        billingCycle: String!
      }

      type MembershipCheckoutResult {
        id: ID!
        status: String!
        checkoutUrl: String!
        reused: Boolean!
      }

      input ContactFormInput {
        firstName: String!
        lastName: String!
        email: String!
        phone: String
        topic: String
        message: String!
        reference: String
        sourcePath: String
      }

      input RegisterMemberInput {
        email: String!
        password: String!
        name: String!
        phone: String
      }

      type OnboardingRunResult {
        success: Boolean!
        organizationId: ID!
        runId: ID!
        instanceCount: Int!
        readiness: JSON
        skippedSessions: JSON
      }

      type SetupIntentResult {
        clientSecret: String!
        setupIntentId: String!
      }

      type MembershipActionResult {
        membership: Membership
        message: String!
      }

      type BillingPortalResult {
        url: String!
      }

      type BillingStats {
        totalRevenue: Float!
        monthlyRevenue: Float!
        currencyCode: String!
        activeSubscriptions: Int!
        activeMemberships: Int!
        pastDueCount: Int!
      }
    `, trainingWorkspaceTypeDefs, retailTypeDefs, counterPaymentTypeDefs, dropInTypeDefs, roomTypeDefs, packTypeDefs, feeTypeDefs, payrollTypeDefs, giftCardTypeDefs, staffIntentTypeDefs, coachProfileTypeDefs],
    resolvers: {
      Query: {
        retailWorkspace,
        retailSaleItems,
        studioSettingsEditor,
        classAvailability,
        myCredits,
        quoteCancellation,
        payrollWorkspace,
        exportPayrollRun,
        roomsWorkspace,
        trainingWorkspace: getTrainingWorkspace,
        operationsWorkspace,
        participationWorkspace,
        exportOperatingData,
        redirectToInit,
        checkClassAvailability,
        getBillingStats,
        billingWorkspace: getBillingWorkspace,
        memberProfile: getMemberProfile,
        memberCheckInCode: getMemberCheckInCode,
        myUpcomingBookingPage: getMyUpcomingBookingPage,
        myStaffIntent: getStaffIntent,
        myPendingStaffIntents: getMyPendingStaffIntents,
        eligibleCoachAccounts,
        schedulingWorkspace: getSchedulingWorkspace,
        instructorAccount: getInstructorAccount,
        rosterSessions: getRosterSessions,
        rosterDetail: getRosterDetail,
        frontDeskWorkspace: getFrontDeskWorkspace,
        reportsDashboard: getReportsDashboard,
        kioskSearchMembers,
        discoveryClasses: getDiscoveryClasses,
        discoveryClassCalendar: getDiscoveryClassCalendar,
        publicStudioSettings: getPublicStudioSettings,
        giftCardOptions, lookupGiftCard, giftCardsWorkspace,
        // Accounts, history and recovery bind to the configured tenant even while its sales are paused.
        storefrontOrganization: async (_root: unknown, _args: unknown, context: any) => (await configuredStorefrontOrganization(context))?.id ?? null,
        publicStudioClassTypes: getPublicStudioClassTypes,
        publicStudioClassType: getPublicStudioClassType,
        publicStudioSchedules: getPublicStudioSchedules,
        publicStudioSchedule: getPublicStudioSchedule,
        publicStudioClassInstances: getPublicStudioClassInstances,
        publicStudioClassInstance: getPublicStudioClassInstance,
        publicStudioInstructors: getPublicStudioInstructors,
        publicStudioInstructor: getPublicStudioInstructor,
        publicStudioMembershipTiers: getPublicStudioMembershipTiers,
        publicStudioMembershipTier: getPublicStudioMembershipTier,
      },
      Mutation: {
        updateRoomAllocation: updateRoom,
        saveRetailItem, quoteRetailSale, sellRetail, returnRetail, closeRetail, reconcileCounterPayment,
        startDropInCheckout, completeDropInCheckout,
        startGiftCardCheckout, confirmGiftCardOrder, redeemGiftCard, refundGiftCard,
        beginStaffIntent, settleStaffIntent, createCoachProfile,
        importMemberContacts,
        bookAppointment, transitionAppointment, rescheduleAppointment, settleAppointmentShare,
        recordTrainingPackage, refundTrainingPackage, saveInstructorAvailability,
        reconcileStudioEntitlements, refreshMyEntitlement,
        saveStudioClassSchedule,
        deleteStudioClassSchedule,
        saveStudioClassInstance,
        replayPaymentEvent,
        runOperationsCommand,
        bookClass,
        joinWaitlist,
        startPackCheckout,
        completePackCheckout, startAppointmentCheckout, completeAppointmentCheckout, sellAtDesk,
        adjustCredits,
        payFee,
        waiveFee,
        refundFee,
        closeClass,
        reopenClass,
        savePayRate,
        addPayLine,
        openPayrollRun,
        lockPayrollRun,
        markPayrollPaid,
        leaveWaitlist,
        changeBookingSpot,
        saveRoomLayout,
        setSpotOutOfService,
        promoteWaitlistBooking,
        promoteFromWaitlist,
        cancelClassBooking,
        cancelClassInstance,
        markClassAttendance,
        undoClassAttendance,
        cancelPastClassBooking,
        recordMemberCheckIn,
        checkOutMember,
        upsertStudioSettings,
        publishStudioParticipationTerms,
        runDeterministicOnboarding,
        registerMember,
        inviteMember,
        setMemberAccountStatus,
        updateMemberProfile,
        changeMemberPassword,
        requestEmailChange,
        confirmEmailChange,
        transitionOnboardingStatus,
        generateUpcomingClassInstances,
        updateClassScheduleCapacity,
        updateClassInstanceCapacity,
        authorizeKioskSession,
        kioskRecordMemberCheckIn,
        kioskRecordGuestCheckIn,
        discoveryBookClass: bookDiscoveryClass,
        submitContactForm,
        initiateMembershipCheckout,
        completeMembershipCheckout,
        refundPayment,
        createStripeSetupIntent,
        cancelMembership,
        cancelMembershipNow,
        freezeMembership,
        unfreezeMembership,
        changeMembershipTier,
        markPaymentRecoveryContacted,
        getStripeBillingPortal,
      },
    },
  });
}
