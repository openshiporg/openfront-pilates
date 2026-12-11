"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { gql } from "graphql-request";
import { studioClient } from "@/features/storefront/lib/config";
import { getAuthHeaders } from "@/features/storefront/lib/data/cookies";

function message(error: unknown, fallback: string) {
  const text = (error as any)?.response?.errors?.[0]?.message;
  return typeof text === "string" && text.length <= 300 && !/prisma|internal|\bat /i.test(text) ? text : fallback;
}

/** Starts the card checkout for one pack and sends the buyer to it. */
export async function redirectToPackCheckout(formData: FormData): Promise<void> {
  const classPackId = String(formData.get("classPackId") || "");
  const headers = await getAuthHeaders();
  if (!Object.keys(headers).length) redirect("/account?returnTo=%2Fpricing");
  let url: string;
  try {
    const result = await studioClient.request<{ startPackCheckout: { checkoutUrl: string } }>(gql`
      mutation StartPackCheckout($classPackId: ID!) { startPackCheckout(classPackId: $classPackId) { id checkoutUrl amount } }
    `, { classPackId }, headers);
    url = result.startPackCheckout.checkoutUrl;
  } catch (error) {
    redirect(`/pricing?error=${encodeURIComponent(message(error, "Checkout could not be started. Try again, or buy this at the front desk."))}`);
  }
  redirect(url);
}

export async function completePackCheckoutAction(providerSessionId: string) {
  const result = await studioClient.request<{ completePackCheckout: { state: string; grantId: string | null } }>(gql`
    mutation CompletePackCheckout($providerSessionId: String!) { completePackCheckout(providerSessionId: $providerSessionId) { state grantId } }
  `, { providerSessionId }, await getAuthHeaders());
  return result.completePackCheckout;
}

export async function completeAppointmentCheckoutAction(providerSessionId: string) {
  const result = await studioClient.request<{ completeAppointmentCheckout: any }>(gql`
    mutation CompleteAppointmentCheckout($providerSessionId: String!) { completeAppointmentCheckout(providerSessionId: $providerSessionId) }
  `, { providerSessionId }, await getAuthHeaders());
  return result.completeAppointmentCheckout as { state?: string } | null;
}

/** Sends the client to the card checkout for their share of a private, duet or trio session. */
export async function redirectToAppointmentCheckout(formData: FormData): Promise<void> {
  const attendeeId = String(formData.get("attendeeId") || "");
  let url: string;
  try {
    const result = await studioClient.request<{ startAppointmentCheckout: { checkoutUrl?: string } }>(gql`
      mutation StartAppointmentCheckout($attendeeId: ID!) { startAppointmentCheckout(attendeeId: $attendeeId) }
    `, { attendeeId }, await getAuthHeaders());
    if (!result.startAppointmentCheckout?.checkoutUrl) throw new Error("No checkout");
    url = result.startAppointmentCheckout.checkoutUrl;
  } catch (error) {
    redirect(`/account/privates?error=${encodeURIComponent(message(error, "Checkout could not be started. Try again, or pay at the front desk."))}`);
  }
  redirect(url);
}

/** Pay now on an owed fee: charges the client's saved card. */
export async function payFeeAction(formData: FormData): Promise<void> {
  const feeId = String(formData.get("feeId") || "");
  try {
    await studioClient.request(gql`mutation PayMyFee($feeId: ID!) { payFee(feeId: $feeId) }`, { feeId }, await getAuthHeaders());
  } catch (error) {
    redirect(`/account/credits?error=${encodeURIComponent(message(error, "The fee was not paid. Update your card or pay at the front desk."))}`);
  }
  revalidatePath("/account/credits");
  redirect("/account/credits?notice=Fee%20paid");
}

export type ClassAvailability = {
  classInstanceId: string; capacityMode: string; capacity: number; confirmed: number; spotsRemaining: number; waitlistCount: number; state: string;
  room: { id: string; name: string; layout: { width: number; height: number; instructor: { x: number; y: number } | null; door: { x: number; y: number } | null } } | null;
  spots: Array<{ id: string; number: number; label: string; apparatus: string; x: number; y: number; state: "free" | "taken" | "yours" | "out_of_service" }>;
  mine: { bookingId: string; spotId: string | null; status: string; waitlistPosition: number | null } | null;
};

/** The room map for one class: which machines are free, taken or out of service. */
export async function loadClassAvailability(classInstanceId: string): Promise<ClassAvailability | null> {
  try {
    const result = await studioClient.request<{ classAvailability: ClassAvailability }>(gql`
      query StorefrontClassAvailability($classInstanceId: ID!) { classAvailability(classInstanceId: $classInstanceId) }
    `, { classInstanceId }, await getAuthHeaders());
    return result.classAvailability;
  } catch {
    return null;
  }
}

export async function changeSpotAction(bookingId: string, spotId: string): Promise<{ success: true } | { success: false; error: string }> {
  try {
    await studioClient.request(gql`mutation ChangeMySpot($bookingId: ID!, $spotId: ID!) { changeBookingSpot(bookingId: $bookingId, spotId: $spotId) }`, { bookingId, spotId }, await getAuthHeaders());
    revalidatePath("/account/bookings");
    return { success: true };
  } catch (error) {
    return { success: false, error: message(error, "Your machine was not changed. Choose another.") };
  }
}

/** What cancelling this booking costs right now, in the studio's own words. */
export async function quoteCancellationAction(bookingId: string): Promise<{ late: boolean; feeAmount: number; message: string } | null> {
  try {
    const result = await studioClient.request<{ quoteCancellation: { late: boolean; feeAmount: number; message: string } }>(gql`
      query StorefrontCancelQuote($bookingId: ID!) { quoteCancellation(bookingId: $bookingId) }
    `, { bookingId }, await getAuthHeaders());
    return result.quoteCancellation;
  } catch {
    return null;
  }
}
