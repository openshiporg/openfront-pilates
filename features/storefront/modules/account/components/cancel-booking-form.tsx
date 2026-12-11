"use client";
import { useEffect, useState } from "react";
import { cancelBookingAction } from "@/features/storefront/lib/actions/bookings";
import { quoteCancellationAction } from "@/features/storefront/lib/actions/packs";
import { Sheet, SheetClose } from "@/features/storefront/modules/common/sheet";
import SubmitButton from "@/features/storefront/modules/common/submit-button";

export function CancelBookingForm({ bookingId, sessionName = "this class", waitlist = false, dropIn = false, lateWindowHours = 0 }: { bookingId: string; sessionName?: string; waitlist?: boolean; dropIn?: boolean; lateWindowHours?: number }) {
  const [open, setOpen] = useState(false);
  // The studio's own answer for this booking right now: free, credit kept, or a fee.
  const [quote, setQuote] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    quoteCancellationAction(bookingId).then((value) => { if (live && value?.message) setQuote(value.message); });
    return () => { live = false; };
  }, [open, bookingId]);
  return (
    <>
      <button type="button" className="sf-btn" data-variant="secondary" data-size="sm" onClick={() => setOpen(true)}>
        {waitlist ? "Leave waitlist" : "Cancel"}
        <span className="sr-only"> {sessionName}</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen} role="alertdialog" title={waitlist ? "Leave the waitlist?" : "Cancel this booking?"} description={sessionName}>
        <p className="sf-sheet-text">{quote ? quote : waitlist ? "You lose your place in the queue." : lateWindowHours ? `This class starts within ${lateWindowHours} hours, so this is a late cancel: your place is released and the ${dropIn ? "drop-in fee isn't refunded" : "class credit isn't returned"}.` : dropIn ? "Your place is released and your drop-in payment is refunded to your card." : "Your place is released. An eligible credit returns to its original allowance."}</p>
        <form action={cancelBookingAction} className="sf-sheet-actions">
          <input type="hidden" name="bookingId" value={bookingId} />
          <SheetClose asChild>
            <button type="button" className="sf-btn" data-variant="secondary">Keep</button>
          </SheetClose>
          <SubmitButton variant="danger" pendingLabel="Cancelling…">{waitlist ? "Leave waitlist" : "Cancel booking"}</SubmitButton>
        </form>
      </Sheet>
    </>
  );
}
