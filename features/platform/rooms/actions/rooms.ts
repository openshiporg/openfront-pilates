"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { studioGraphql } from "@/features/platform/lib/studio-graphql";
import { staffActionError } from "@/features/platform/lib/action-error";

const ROOMS = "/dashboard/platform/rooms";
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function loadRooms() {
  const response = await studioGraphql<{ roomsWorkspace: any[] }>(`query RoomsWorkspace { roomsWorkspace }`);
  if (!response.success) return { ok: false as const, error: staffActionError(response, "Rooms could not be loaded. Refresh to try again.") };
  return { ok: true as const, rooms: response.data.roomsWorkspace };
}

export type LayoutSpot = { id?: string | null; number: number; label?: string | null; apparatus: string; x: number; y: number };

export async function saveRoomLayoutAction(roomId: string, layout: { width: number; height: number; instructor: { x: number; y: number } | null; door: { x: number; y: number } | null }, spots: LayoutSpot[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const response = await studioGraphql(`mutation SaveRoomLayout($roomId: ID!, $layout: JSON!, $spots: JSON!) { saveRoomLayout(roomId: $roomId, layout: $layout, spots: $spots) }`, { roomId, layout, spots });
  if (!response.success) return { ok: false, error: staffActionError(response, "The room was not saved. Try again.") };
  revalidatePath(ROOMS);
  return { ok: true };
}

export async function spotServiceAction(form: FormData): Promise<void> {
  const outOfService = text(form, "outOfService") === "true";
  const until = text(form, "until");
  const response = await studioGraphql<any>(`
    mutation SetSpotOutOfService($spotId: ID!, $outOfService: Boolean!, $until: String, $notes: String) {
      setSpotOutOfService(spotId: $spotId, outOfService: $outOfService, until: $until, notes: $notes)
    }
  `, { spotId: text(form, "spotId"), outOfService, until: until ? new Date(`${until}T23:59:59`).toISOString() : null, notes: text(form, "notes") || null });
  if (!response.success) redirect(`${ROOMS}?error=${encodeURIComponent(staffActionError(response, "The machine was not changed. Try again."))}`);
  revalidatePath(ROOMS);
  const result = response.data.setSpotOutOfService ?? {};
  const unresolved = Array.isArray(result.unresolved) ? result.unresolved.length : 0;
  redirect(`${ROOMS}?notice=${encodeURIComponent(outOfService ? `Machine out of service. ${result.moved ?? 0} booking${result.moved === 1 ? "" : "s"} moved${unresolved ? `, ${unresolved} need a new machine from the roster` : ""}.` : "Machine back in service.")}`);
}
