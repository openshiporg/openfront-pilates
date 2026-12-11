"use client";

import { useEffect, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { bookClass } from "@/features/storefront/lib/actions/classes";
import { changeSpotAction, loadClassAvailability, type ClassAvailability } from "@/features/storefront/lib/actions/packs";
import { redirectToDropInCheckout } from "@/features/storefront/lib/actions/drop-in";
import { acceptParticipationTermsAction } from "@/features/storefront/lib/actions/participation";
import { contactPath } from "@/features/storefront/lib/contact-config";
import { difficultyLabel } from "@/features/storefront/lib/presentation";
import { bookingReturnPath, joinPath } from "@/features/storefront/lib/return-path";
import { SessionState } from "@/features/storefront/modules/common/training";
import { Sheet } from "@/features/storefront/modules/common/sheet";
import { Banner } from "@/features/storefront/modules/common/ui";
import LoginPage from "@/features/storefront/screens/LoginPage";
import { formatClassCreditsLeft, isUnlimitedCredits } from "@/lib/class-credits";

/** Who is looking at the booking sheet, resolved on the server so the sheet opens on the right step. */
export type BookingViewer = {
  signedIn: boolean;
  membership: "active" | "attention" | "none";
  signupsAllowed: boolean;
  /** Class credits from packs or an intro offer that can pay for a group class. */
  packCredits?: number;
  /** Club's online drop-in price in cents; 0 when drop-ins are arranged by the front desk. */
  dropInPrice?: number;
  /** Hours before class inside which a member's cancel forfeits the credit; 0 when the club has no window. */
  lateCancelHours?: number;
  /** A drop-in checkout that couldn't start, shown on the membership step. */
  dropInError?: string | null;
  /** The member's upcoming confirmed or waitlisted bookings, by session id. */
  bookings?: Record<string, { status: "confirmed" | "waitlisted"; waitlistPosition?: number | null }>;
  /** Published participation terms, accepted at sign-up. */
  terms?: { policyId: string; version: string } | null;
  /** Signed-in member's standing against the current participation terms. */
  participation?: { policyId: string; version: string; accepted: boolean; termsHref: string } | null;
};

type ClassBookingModalProps = {
  isOpen: boolean;
  onClose: () => void;
  classData: {
    id: string;          // ClassInstance.id
    name: string;
    instructor: string;
    time: string;
    duration: number;
    spots: number;
    capacity: number;
    waitlist?: number;
    difficulty?: string;
    date?: string;
    location?: string;
    isBookable?: boolean;
  };
  viewer?: BookingViewer;
  onBookingSuccess?: () => void;
  onReturnFocus?: () => void;
};

type Result =
  | { success: true; waitlist: boolean; title: string; message: string }
  | { success: false; message: string; actionHref?: string; actionLabel?: string };

export default function ClassBookingModal({
  isOpen,
  onClose,
  classData,
  viewer,
  onBookingSuccess,
  onReturnFocus,
}: ClassBookingModalProps) {
  const [result, setResult] = useState<Result | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [room, setRoom] = useState<ClassAvailability | null>(null);
  const [spotId, setSpotId] = useState<string | null>(null);
  // One key for this open dialog: if the answer to a booking is lost, pressing Book again returns that booking.
  const [requestKey] = useState(() => crypto.randomUUID());
  const router = useRouter();
  const reloadRoom = () => loadClassAvailability(classData.id).then(setRoom);
  useEffect(() => {
    let live = true;
    loadClassAvailability(classData.id).then((value) => { if (live) setRoom(value); });
    return () => { live = false; };
  }, [classData.id]);
  const returnTo = bookingReturnPath(classData.id);

  const handleBook = () => {
    startTransition(async () => {
      const res = await bookClass(classData.id, spotId, requestKey);
      if (!res.success && res.code === "SPOT_TAKEN") { setSpotId(null); await reloadRoom(); }
      if (res.success) {
        const waitlist = res.status === "waitlisted";
        setResult({
          success: true,
          waitlist,
          title: waitlist ? `On the waitlist${res.waitlistPosition ? ` · position ${res.waitlistPosition}` : ""}` : res.spotLabel ? `Booked · ${res.spotLabel}` : "Booked",
          message: waitlist
            ? "Not a confirmed space yet."
            : isUnlimitedCredits(res.creditsRemaining) ? "Unlimited classes on your plan." : `${formatClassCreditsLeft(res.creditsRemaining) ?? "Booking confirmed"}.`,
        });
        router.refresh();
        onBookingSuccess?.();
      } else {
        setResult({
          success: false,
          message: res.error,
          actionHref: res.actionHref,
          actionLabel: res.actionLabel,
        });
      }
    });
  };

  const handleChangeSpot = () => {
    const bookingId = room?.mine?.bookingId;
    if (!bookingId || !spotId) return;
    startTransition(async () => {
      const res = await changeSpotAction(bookingId, spotId);
      await reloadRoom();
      setSpotId(null);
      setResult(res.success ? { success: true, waitlist: false, title: "Machine changed", message: "Your booking is on the new machine." } : { success: false, message: res.error });
    });
  };

  const handleAcceptTerms = (policyId: string) => {
    startTransition(async () => {
      const accepted = await acceptParticipationTermsAction(policyId);
      if (accepted.success) { setTermsError(null); setTermsAccepted(true); router.refresh(); }
      else setTermsError(accepted.error || "Your acceptance wasn't saved. Try again.");
    });
  };

  const handleClose = () => {
    setResult(null);
    setTermsError(null);
    onClose();
  };

  const hasMap = room?.capacityMode === "pick_a_spot" && Boolean(room.room) && room.spots.length > 0;
  const isFull = room ? room.spotsRemaining <= 0 : classData.spots <= 0;
  const hasCredits = (viewer?.packCredits ?? 0) > 0;
  const picked = room?.spots.find((spot) => spot.id === spotId) ?? null;
  const mySpot = room?.spots.find((spot) => spot.state === "yours") ?? null;
  const roomMap = hasMap && room?.room ? (
    <RoomMap room={room} selected={spotId} onSelect={setSpotId} disabled={isPending} />
  ) : null;
  const isBookable = classData.isBookable !== false;
  const level = difficultyLabel(classData.difficulty);
  const when = [classData.date, classData.time].filter(Boolean).join(" · ");
  const contactLink = <Link href={contactPath("booking", returnTo)} className="sf-link">Contact the club</Link>;
  const dropInPrice = viewer?.dropInPrice && viewer.dropInPrice >= 50 ? viewer.dropInPrice : 0;
  const dropInLabel = dropInPrice ? `$${(dropInPrice / 100).toFixed(dropInPrice % 100 ? 2 : 0)}` : "";
  const canDropIn = Boolean(dropInPrice) && isBookable && classData.spots > 0;
  const existing = viewer?.bookings?.[classData.id];
  const needsTerms = Boolean(viewer?.participation && !viewer.participation.accepted && !termsAccepted);
  const step = !viewer || result ? "book" : existing ? "booked" : !viewer.signedIn ? "account" : viewer.membership === "none" && !hasCredits ? (needsTerms && canDropIn ? "terms" : "membership") : viewer.membership === "attention" && !hasCredits ? "attention" : needsTerms ? "terms" : "book";

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => { if (!open && !isPending) handleClose(); }}
      title={classData.name}
      description={when}
      dismissible={!isPending}
      onCloseAutoFocus={(event) => { if (onReturnFocus) { event.preventDefault(); onReturnFocus(); } }}
    >
      <dl className="sf-facts">
        <div><dt>Spaces</dt><dd><SessionState spots={classData.spots} capacity={classData.capacity} waitlist={classData.waitlist} long /></dd></div>
        <div><dt>Instructor</dt><dd>{classData.instructor || "Not published"}</dd></div>
        <div><dt>Length</dt><dd>{classData.duration} min</dd></div>
        {level ? <div><dt>Level</dt><dd>{level}</dd></div> : null}
        {classData.location ? <div><dt>Location</dt><dd>{classData.location}</dd></div> : null}
      </dl>

      {step === "booked" && existing ? (
        <>
          <Banner
            tone={existing.status === "waitlisted" ? "warn" : "ok"}
            title={existing.status === "waitlisted" ? `You’re on the waitlist${existing.waitlistPosition ? ` · position ${existing.waitlistPosition}` : ""}` : "You’re booked for this class"}
          >
            {existing.status === "waitlisted" ? "If a place opens, it’s offered in waitlist order while your membership and credits still allow it. Leave the waitlist from your bookings." : mySpot ? `You’re on ${mySpot.label}. Pick a free machine to move, or cancel from your bookings if you can’t make it.` : "Cancel from your bookings if you can’t make it."}
          </Banner>
          {existing.status === "confirmed" ? roomMap : null}
          <div className="sf-sheet-actions">
            {existing.status === "confirmed" && picked ? (
              <button type="button" className="sf-btn" data-variant="accent" onClick={handleChangeSpot} disabled={isPending}>
                {isPending ? <Loader2 className="sf-spin" aria-hidden="true" /> : null}
                {isPending ? "Moving…" : `Move to ${picked.label}`}
              </button>
            ) : <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose}>Close</button>}
            <Link href="/account/bookings" className="sf-btn" data-variant={picked ? "secondary" : "accent"}>Your bookings</Link>
          </div>
        </>
      ) : step === "account" ? (
        <>
          <Banner
            title={viewer?.signupsAllowed ? "Create an account or sign in to book" : "Sign in to book"}
            action={dropInPrice ? undefined : <Link href={contactPath("trial", returnTo)} className="sf-link">Ask about a drop-in or trial visit</Link>}
          >
            {dropInPrice
              ? `You’ll come back to this class to confirm. Visiting once? Sign in or create an account, then drop in for ${dropInLabel}.`
              : "You’ll come back to this class to confirm. Visiting once? Drop-ins and trial visits are arranged by the front desk."}
          </Banner>
          <LoginPage redirectTo={returnTo} allowSignup={viewer?.signupsAllowed} defaultView="signup" terms={viewer?.terms} />
        </>
      ) : step === "terms" && viewer?.participation ? (
        <>
          <Banner tone="warn" title="Accept the participation terms to book">
            Read the <Link href={viewer.participation.termsHref} className="sf-link" target="_blank">participation terms</Link> (version {viewer.participation.version}). The club records your acceptance once for this version.
          </Banner>
          {termsError ? <Banner tone="bad" action={contactLink}>{termsError}</Banner> : null}
          <form className="sf-form" onSubmit={(event) => { event.preventDefault(); handleAcceptTerms(viewer.participation!.policyId); }}>
            <label className="sf-check"><input type="checkbox" name="acceptTerms" required /><span>I accept the participation terms, version {viewer.participation.version}</span></label>
            <div className="sf-sheet-actions">
              <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose} disabled={isPending}>Close</button>
              <button type="submit" className="sf-btn" data-variant="accent" disabled={isPending}>
                {isPending ? <Loader2 className="sf-spin" aria-hidden="true" /> : null}
                {isPending ? "Saving…" : "Accept and continue"}
              </button>
            </div>
          </form>
        </>
      ) : step === "membership" ? (
        <>
          {canDropIn ? (
            <Banner title={`Drop in for ${dropInLabel}`} action={contactLink}>
              Pay for this one class now and your place is confirmed.{viewer?.lateCancelHours ? ` Cancel at least ${viewer.lateCancelHours} hours before class for a full refund.` : " Cancel before class for a full refund."} Coming regularly? A membership includes classes.
            </Banner>
          ) : (
            <Banner tone="warn" title="A membership is needed to book classes" action={contactLink}>
              {dropInPrice && classData.spots <= 0 ? "This class is full, so drop-ins can’t book it. " : ""}Choose a plan, then you’ll come back to this class to confirm.
            </Banner>
          )}
          {viewer?.dropInError ? <Banner tone="bad" action={contactLink}>{viewer.dropInError}</Banner> : null}
          {canDropIn ? (
            <form action={redirectToDropInCheckout} className="sf-sheet-actions">
              <input type="hidden" name="classInstanceId" value={classData.id} />
              <Link href={joinPath(null, returnTo)} className="sf-btn" data-variant="secondary">Choose membership</Link>
              <DropInSubmit label={`Pay ${dropInLabel} and book`} />
            </form>
          ) : (
            <div className="sf-sheet-actions">
              <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose}>Close</button>
              <Link href={joinPath(null, returnTo)} className="sf-btn" data-variant="accent">Choose membership</Link>
            </div>
          )}
        </>
      ) : step === "attention" ? (
        <>
          <Banner tone="warn" title="Your membership needs attention before you can book" action={contactLink} />
          <div className="sf-sheet-actions">
            <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose}>Close</button>
            <Link href="/account/membership" className="sf-btn" data-variant="accent">Review membership</Link>
          </div>
        </>
      ) : (
        <>
          {result && result.success ? (
            <Banner tone={result.waitlist ? "warn" : "ok"} title={result.title}>{result.message}</Banner>
          ) : result ? (
            <Banner tone="bad" action={contactLink}>{result.message}</Banner>
          ) : null}

          {result && result.success ? (
            <div className="sf-sheet-actions">
              <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose}>Done</button>
              <Link href="/account/bookings" className="sf-btn">Your bookings</Link>
            </div>
          ) : result && !result.success && result.actionHref && result.actionLabel ? (
            <div className="sf-sheet-actions">
              <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose}>Close</button>
              <Link href={result.actionHref} className="sf-btn" data-variant="accent">{result.actionLabel}</Link>
            </div>
          ) : (
            <>
            {isBookable && !isFull ? roomMap : null}
            {isBookable && !isFull && viewer?.membership !== "active" && hasCredits ? <p className="sf-meta">Uses one class credit · {viewer?.packCredits} left</p> : null}
            {isBookable && !isFull && viewer?.lateCancelHours ? <p className="sf-meta">Can’t make it? Cancel at least {viewer.lateCancelHours} hours before class to keep your credit.</p> : null}
            <div className="sf-sheet-actions">
              <button type="button" className="sf-btn" data-variant="secondary" onClick={handleClose} disabled={isPending}>Cancel</button>
              <button type="button" className="sf-btn" data-variant="accent" onClick={handleBook} disabled={isPending || !isBookable || (hasMap && !isFull && !picked)}>
                {isPending ? <Loader2 className="sf-spin" aria-hidden="true" /> : null}
                {!isBookable ? "Unavailable" : isPending ? (isFull ? "Joining…" : "Booking…") : isFull ? "Join waitlist" : hasMap ? (picked ? `Book ${picked.label}` : "Pick a machine") : "Confirm booking"}
              </button>
            </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function DropInSubmit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="sf-btn" data-variant="accent" disabled={pending}>
      {pending ? <Loader2 className="sf-spin" aria-hidden="true" /> : null}
      {pending ? "Opening checkout…" : label}
    </button>
  );
}

/** The room as the studio laid it out. Taken machines never say who has them. */
function RoomMap({ room, selected, onSelect, disabled }: { room: ClassAvailability; selected: string | null; onSelect: (id: string | null) => void; disabled?: boolean }) {
  const layout = room.room!.layout;
  const free = room.spots.filter((spot) => spot.state === "free").length;
  return (
    <div className="sf-stack" data-gap="sm">
      <div className="sf-row" data-between>
        <strong>{room.room!.name}</strong>
        <span className="sf-meta">{free} of {room.capacity} free</span>
      </div>
      <div className="sf-roommap" role="group" aria-label={`Machines in ${room.room!.name}`} style={{ gridTemplateColumns: `repeat(${layout.width}, minmax(0, 1fr))` }}>
        {layout.instructor ? <span className="sf-roommark" style={{ gridColumn: layout.instructor.x + 1, gridRow: layout.instructor.y + 1 }}>Teacher</span> : null}
        {layout.door ? <span className="sf-roommark" style={{ gridColumn: layout.door.x + 1, gridRow: layout.door.y + 1 }}>Door</span> : null}
        {room.spots.map((spot) => {
          const label = spot.state === "free" ? "free" : spot.state === "yours" ? "yours" : spot.state === "taken" ? "taken" : "out of service";
          return (
            <button
              key={spot.id}
              type="button"
              className="sf-spot"
              data-state={spot.state}
              aria-pressed={selected === spot.id}
              aria-label={`${spot.label}, ${spot.apparatus}, ${label}`}
              title={`${spot.label} · ${label}`}
              disabled={disabled || spot.state !== "free"}
              onClick={() => onSelect(selected === spot.id ? null : spot.id)}
              style={{ gridColumn: spot.x + 1, gridRow: spot.y + 1 }}
            >
              {spot.number}
            </button>
          );
        })}
      </div>
      <p className="sf-roomkey"><span data-state="free">Free</span><span data-state="taken">Taken</span><span data-state="out_of_service">Out of service</span>{room.mine?.spotId ? <span data-state="yours">Yours</span> : null}</p>
    </div>
  );
}
