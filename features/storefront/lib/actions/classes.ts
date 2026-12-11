"use server";

import { publicSignupsAllowed } from "@/lib/public-signup";
import { gql } from "graphql-request";
import { studioClient } from "@/features/storefront/lib/config";
import { getAuthHeaders } from "@/features/storefront/lib/data/cookies";
import {
  accountSignInPath,
  bookingReturnPath,
  joinPath,
} from "@/features/storefront/lib/return-path";

export type BookClassResult =
  | {
      success: true;
      bookingId: string;
      status: "confirmed" | "waitlisted";
      waitlistPosition: number | null;
      creditsRemaining: number;
      spotLabel?: string | null;
    }
  | {
      success: false;
      code:
        | "AUTH_REQUIRED"
        | "MEMBER_REQUIRED"
        | "MEMBERSHIP_REQUIRED"
        | "CREDITS_REQUIRED"
        | "ALREADY_BOOKED"
        | "SCHEDULE_CONFLICT"
        | "PARTICIPATION_REQUIRED"
        | "SPOT_TAKEN"
        | "FEE_OWED"
        | "BOOKING_UNAVAILABLE";
      error: string;
      actionHref?: string;
      actionLabel?: string;
    };

function bookingFailure(message: string, classInstanceId: string): BookClassResult {
  const normalized = message.toLowerCase();
  const returnTo = bookingReturnPath(classInstanceId);
  if (normalized.includes("authentication") || normalized.includes("session expired")) {
    return {
      success: false,
      code: "AUTH_REQUIRED",
      error: "Sign in to continue with this class booking.",
      actionHref: accountSignInPath(returnTo),
      actionLabel: publicSignupsAllowed() ? "Sign in or create account" : "Sign in",
    };
  }
  if (normalized.includes("choose another") || normalized.includes("no machine is free") || normalized.includes("join the waitlist instead")) {
    return { success: false, code: "SPOT_TAKEN", error: message };
  }
  if (normalized.includes("fee owed")) {
    return { success: false, code: "FEE_OWED", error: "You have a fee owed. Pay it before booking.", actionHref: "/account/credits", actionLabel: "Pay the fee" };
  }
  if (normalized.includes("buy a class pack")) {
    return { success: false, code: "CREDITS_REQUIRED", error: "You need a class pack, intro offer or membership to book this class.", actionHref: "/pricing", actionLabel: "See prices" };
  }
  if (normalized.includes("needs a completed intro class") || normalized.includes("classes open for booking") || normalized.includes("your plan allows") || normalized.includes("off-peak membership") || normalized.includes("membership payment failed")) {
    return { success: false, code: "BOOKING_UNAVAILABLE", error: message };
  }
  if (normalized.includes("sign in as a client") || normalized.includes("no member profile") || normalized.includes("member not linked")) {
    return {
      success: false,
      code: "MEMBER_REQUIRED",
      error: "This account has no client profile. Ask the front desk to set one up.",
    };
  }
  if (normalized.includes("no active membership")) {
    return {
      success: false,
      code: "MEMBERSHIP_REQUIRED",
      error: "An active membership is required for this class.",
      actionHref: joinPath(null, returnTo),
      actionLabel: "Choose membership",
    };
  }
  if (normalized.includes("no class credits")) {
    return {
      success: false,
      code: "CREDITS_REQUIRED",
      error: "No class credits are left for this class’s date.",
      actionHref: "/pricing",
      actionLabel: "Buy credits",
    };
  }
  if (normalized.includes("already has an active booking")) {
    return {
      success: false,
      code: "ALREADY_BOOKED",
      error: "This class is already in your bookings. Cancel it there if you can’t make it.",
      actionHref: "/account/bookings",
      actionLabel: "Your bookings",
    };
  }
  if (normalized.includes("overlapping class")) {
    return {
      success: false,
      code: "SCHEDULE_CONFLICT",
      error: "You’re already booked into another class at this time. Cancel that booking first to take this one.",
      actionHref: "/account/bookings",
      actionLabel: "Your bookings",
    };
  }
  if (normalized.includes("overlapping private appointment")) {
    return {
      success: false,
      code: "SCHEDULE_CONFLICT",
      error: "You have a private session appointment at this time.",
      actionHref: "/account/privates",
      actionLabel: "Private sessions",
    };
  }
  if (normalized.includes("concurrent booking limit")) {
    return {
      success: false,
      code: "SCHEDULE_CONFLICT",
      error: "Your plan’s limit on upcoming bookings is reached. Cancel an upcoming booking to book this class.",
      actionHref: "/account/bookings",
      actionLabel: "Your bookings",
    };
  }
  if (normalized.includes("frozen") || normalized.includes("outside the paid membership period") || normalized.includes("freeze is being finalized")) {
    return {
      success: false,
      code: "MEMBERSHIP_REQUIRED",
      error: "Your membership doesn’t cover this class’s date.",
      actionHref: "/account/membership",
      actionLabel: "Review membership",
    };
  }
  if (normalized.includes("waiver") || normalized.includes("verification is required") || normalized.includes("facility closure")) {
    return {
      success: false,
      code: "PARTICIPATION_REQUIRED",
      error: normalized.includes("facility closure")
        ? "This class can’t be booked while the facility is closed."
        : normalized.includes("waiver")
          ? "Accept the current participation terms before you book."
          : "The club needs to confirm your participation details before you book.",
      actionHref: "/account/participation",
      actionLabel: "Participation",
    };
  }
  if (normalized.includes("has been cancelled") || normalized.includes("past classes")) {
    return {
      success: false,
      code: "BOOKING_UNAVAILABLE",
      error: "This class is no longer open for booking.",
      actionHref: "/schedule",
      actionLabel: "Back to schedule",
    };
  }
  return {
    success: false,
    code: "BOOKING_UNAVAILABLE",
    error: "This booking could not be completed. Refresh the schedule and try another available session.",
  };
}

/**
 * Book a class instance for the signed-in client, on the machine they picked when the class has
 * numbered machines. The server decides what pays for it: a membership allowance or a pack credit.
 */
export async function bookClass(classInstanceId: string, spotId: string | null = null, requestKey: string | null = null): Promise<BookClassResult> {
  try {
    const headers = await getAuthHeaders();
    if (!Object.keys(headers).length) {
      return bookingFailure("Authentication required", classInstanceId);
    }

    // Call the bookClass mutation
    const result = await studioClient.request<any>(
      gql`
        mutation BookClass($classInstanceId: ID!, $spotId: ID, $idempotencyKey: String) {
          bookClass(classInstanceId: $classInstanceId, spotId: $spotId, idempotencyKey: $idempotencyKey) {
            booking { id status waitlistPosition }
            spot { id number label }
            creditsRemaining
          }
        }
      `,
      { classInstanceId, spotId, idempotencyKey: requestKey },
      headers
    );

    return {
      success: true,
      bookingId: result.bookClass.booking.id,
      status: result.bookClass.booking.status,
      waitlistPosition: result.bookClass.booking.waitlistPosition ?? null,
      creditsRemaining: result.bookClass.creditsRemaining,
      spotLabel: result.bookClass.spot?.label ?? null,
    };
  } catch (e: any) {
    const msg = e?.response?.errors?.[0]?.message ?? e?.message ?? "Booking failed";
    return bookingFailure(msg, classInstanceId);
  }
}
