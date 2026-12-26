"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { studioGraphql as keystoneClient } from "@/features/platform/lib/studio-graphql";
import { staffActionError } from "@/features/platform/lib/action-error";
import {
  MARK_CLASS_ATTENDANCE_DOCUMENT,
  PROMOTE_FROM_WAITLIST_DOCUMENT,
  ROSTER_DETAIL_DOCUMENT,
  ROSTER_SESSIONS_DOCUMENT,
  UNDO_CLASS_ATTENDANCE_DOCUMENT,
  CANCEL_PAST_CLASS_BOOKING_DOCUMENT,
} from "../graphql";

function revalidateRosterViews(classInstanceId: string) {
  revalidatePath(`/dashboard/platform/rosters/${classInstanceId}`);
  revalidatePath("/dashboard/platform/rosters");
  revalidatePath("/account/instructor");
}

export type RosterQuery = { q?: string; state?: string; from?: string; to?: string; sort?: string; skip?: number };

/** One page of the roster queue; a failed load is returned as an error, never as an empty queue. */
export async function getRosterSessionPage(query: RosterQuery) {
  const response = await keystoneClient<{ rosterSessions: any }>(ROSTER_SESSIONS_DOCUMENT, query);
  if (!response.success) return { ok: false as const, error: staffActionError(response, "Rosters could not be loaded. Refresh to try again.") };
  return { ok: true as const, data: response.data.rosterSessions };
}

export async function getRosterDetail(classInstanceId: string, pages: { confirmedSkip?: number; waitlistSkip?: number; otherSkip?: number } = {}) {
  const response = await keystoneClient<{ rosterDetail: any | null }>(
    ROSTER_DETAIL_DOCUMENT,
    { classInstanceId, confirmedSkip: pages.confirmedSkip ?? 0, waitlistSkip: pages.waitlistSkip ?? 0, otherSkip: pages.otherSkip ?? 0 },
  );
  if (!response.success) throw new Error(response.error);
  return response.data.rosterDetail;
}

/** A refusal is returned, not thrown: production hides thrown messages behind the error page. The roster is re-read either way. */
export async function markRosterAttendance(formData: FormData): Promise<{ error: string } | void> {
  const bookingId = formData.get("bookingId")?.toString();
  const memberId = formData.get("memberId")?.toString();
  const classScheduleId = formData.get("classScheduleId")?.toString();
  const classInstanceId = formData.get("classInstanceId")?.toString();
  const outcome = formData.get("outcome")?.toString() || "attended";
  const minutesLateRaw = formData.get("minutesLate")?.toString();
  const notes = formData.get("notes")?.toString().trim();
  if (!bookingId || !memberId || !classScheduleId || !classInstanceId) throw new Error("Missing attendance inputs.");

  const parsedMinutesLate = Number.parseInt(minutesLateRaw || "", 10);
  const response = await keystoneClient(MARK_CLASS_ATTENDANCE_DOCUMENT, {
    bookingId,
    outcome,
    minutesLate: Number.isFinite(parsedMinutesLate) ? parsedMinutesLate : null,
    notes: notes || null,
  });
  revalidateRosterViews(classInstanceId);
  if (!response.success) return { error: staffActionError(response, "Attendance was not confirmed. Check the roster before trying again.") };
}

/** Staff correction: put a mistakenly checked-in booking back to Unmarked. */
export async function undoRosterAttendance(formData: FormData): Promise<{ error: string } | void> {
  const bookingId = formData.get("bookingId")?.toString();
  const classInstanceId = formData.get("classInstanceId")?.toString();
  if (!bookingId || !classInstanceId) throw new Error("Missing attendance inputs.");
  const response = await keystoneClient(UNDO_CLASS_ATTENDANCE_DOCUMENT, { bookingId });
  revalidateRosterViews(classInstanceId);
  if (!response.success) return { error: staffActionError(response, "The undo was not confirmed. Check the roster before trying again.") };
}

export async function cancelPastRosterBooking(formData: FormData): Promise<void> {
  const bookingId = formData.get("bookingId")?.toString();
  const classInstanceId = formData.get("classInstanceId")?.toString();
  const reason = formData.get("reason")?.toString().trim() ?? "";
  if (!bookingId || !classInstanceId) throw new Error("Missing booking inputs.");
  if (reason.length < 3) throw new Error("Give a reason of at least 3 characters.");
  const response = await keystoneClient(CANCEL_PAST_CLASS_BOOKING_DOCUMENT, { bookingId, reason });
  if (!response.success) throw new Error(response.error);
  revalidateRosterViews(classInstanceId);
}

export async function promoteWaitlistBooking(formData: FormData): Promise<void> {
  const classInstanceId = formData.get("classInstanceId")?.toString();
  if (!classInstanceId) throw new Error("Missing waitlist promotion input.");

  const response = await keystoneClient(PROMOTE_FROM_WAITLIST_DOCUMENT, {
    classInstanceId,
  });
  if (!response.success) throw new Error(response.error);
  if (!response.data?.promoteFromWaitlist?.promoted) {
    throw new Error(response.data?.promoteFromWaitlist?.message || "Waitlist promotion failed.");
  }
  revalidateRosterViews(classInstanceId);
}

/** Close class: unmarked clients become no-shows, fees are assessed and the instructor's pay line is written. */
export async function closeClassAction(formData: FormData): Promise<void> {
  const classInstanceId = formData.get("classInstanceId")?.toString() ?? "";
  const reopen = formData.get("operation") === "reopen";
  const response = await keystoneClient<any>(
    reopen ? `mutation ReopenClass($classInstanceId: ID!) { reopenClass(classInstanceId: $classInstanceId) }` : `mutation CloseClass($classInstanceId: ID!) { closeClass(classInstanceId: $classInstanceId) }`,
    { classInstanceId },
  );
  const path = `/dashboard/platform/rosters/${encodeURIComponent(classInstanceId)}`;
  if (!response.success) redirect(`${path}?error=${encodeURIComponent(staffActionError(response, reopen ? "The class was not reopened. Try again." : "The class was not closed. Try again."))}`);
  revalidateRosterViews(classInstanceId);
  revalidatePath("/dashboard/platform/payroll");
  const result = reopen ? null : response.data.closeClass;
  redirect(`${path}?notice=${encodeURIComponent(reopen ? "Class reopened. Attendance can be corrected." : result?.alreadyClosed ? "This class was already closed." : `Class closed: ${result?.attended ?? 0} attended, ${result?.noShows ?? 0} no-show${result?.noShows === 1 ? "" : "s"}. The instructor's pay line is in Payroll.`)}`);
}
