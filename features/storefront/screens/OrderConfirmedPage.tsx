import Link from "next/link";
import { CheckCircle2, Clock3, Receipt } from "lucide-react";
import { completeAppointmentCheckoutAction, completePackCheckoutAction } from "@/features/storefront/lib/actions/packs";
import { getMyCredits } from "@/features/storefront/lib/data/packs";

/** Where the card checkout returns a buyer: grants the paid pack, or settles a session share. */
export default async function OrderConfirmedPage({ kind, sessionId }: { kind?: string; sessionId?: string }) {
  const valid = Boolean(sessionId && /^cs_[A-Za-z0-9_]{1,250}$/.test(sessionId));
  const appointment = kind === "appointment";
  let state = "unknown";
  let grantId: string | null = null;
  if (valid && sessionId) {
    try {
      if (appointment) {
        const result = await completeAppointmentCheckoutAction(sessionId);
        state = String((result as any)?.status || "pending");
      } else {
        const result = await completePackCheckoutAction(sessionId);
        state = result.state;
        grantId = result.grantId;
      }
    } catch { state = "pending"; }
  }
  const credits = state === "granted" ? await getMyCredits() : null;
  const grant = credits?.grants.find((row) => row.id === grantId) ?? null;
  const retryHref = `/order/confirmed?kind=${appointment ? "appointment" : "pack"}&session_id=${encodeURIComponent(sessionId || "")}`;

  return (
    <div className="sf-wrap">
      <div className="sf-outcome sf-rise">
        {state === "granted" ? (
          <>
            <span className="sf-outcome-mark" data-tone="ok"><CheckCircle2 aria-hidden="true" /></span>
            <h1 className="sf-h1">Your credits are ready</h1>
            <p className="sf-lead">Payment received. Pick a class and choose your machine.</p>
            {grant ? (
              <dl className="sf-facts" style={{ width: "100%" }}>
                <div><dt>Bought</dt><dd>{grant.name}</dd></div>
                <div><dt>Credits</dt><dd>{grant.remaining} of {grant.quantity}</dd></div>
                <div><dt>Valid until</dt><dd>{grant.expiresAt ? new Date(grant.expiresAt).toLocaleDateString("en-US", { dateStyle: "long" }) : "Starts on your first booking"}</dd></div>
              </dl>
            ) : null}
            <div className="sf-actions">
              <Link href="/schedule" className="sf-btn" data-variant="accent">Book a class</Link>
              <Link href="/account/credits" className="sf-btn" data-variant="secondary">Your credits</Link>
            </div>
          </>
        ) : state === "settled" ? (
          <>
            <span className="sf-outcome-mark" data-tone="ok"><CheckCircle2 aria-hidden="true" /></span>
            <h1 className="sf-h1">Your share is paid</h1>
            <p className="sf-lead">Payment received. Your session is confirmed once every share is covered.</p>
            <div className="sf-actions"><Link href="/account/privates" className="sf-btn" data-variant="accent">Your sessions</Link></div>
          </>
        ) : state === "refund_required" ? (
          <>
            <span className="sf-outcome-mark" data-tone="warn"><Clock3 aria-hidden="true" /></span>
            <h1 className="sf-h1">The session was no longer held</h1>
            <p className="sf-lead">Your payment arrived after the hold on this session ended. The front desk has it on record and will refund it or rebook you.</p>
            <div className="sf-actions"><Link href="/contact" className="sf-btn" data-variant="accent">Contact the studio</Link></div>
          </>
        ) : state === "expired" ? (
          <>
            <span className="sf-outcome-mark"><Receipt aria-hidden="true" /></span>
            <h1 className="sf-h1">Checkout expired</h1>
            <p className="sf-lead">You weren’t charged. Start again when you’re ready.</p>
            <div className="sf-actions"><Link href={appointment ? "/account/privates" : "/pricing"} className="sf-btn" data-variant="accent">{appointment ? "Your sessions" : "Back to prices"}</Link></div>
          </>
        ) : valid ? (
          <>
            <span className="sf-outcome-mark" data-tone="warn"><Clock3 aria-hidden="true" /></span>
            <h1 className="sf-h1">Confirming your payment</h1>
            <p className="sf-lead">This can take a moment. Please don’t pay again: check again shortly, or contact the front desk with your checkout time.</p>
            <div className="sf-actions" data-stack>
              <Link href={retryHref} className="sf-btn">Check again</Link>
              <Link href="/account/credits" className="sf-btn" data-variant="secondary">Your credits</Link>
            </div>
          </>
        ) : (
          <>
            <span className="sf-outcome-mark"><Receipt aria-hidden="true" /></span>
            <h1 className="sf-h1">Nothing to confirm</h1>
            <p className="sf-lead">This page confirms a purchase after checkout, and this link didn’t come from one.</p>
            <div className="sf-actions"><Link href="/pricing" className="sf-btn" data-variant="accent">See prices</Link></div>
          </>
        )}
      </div>
    </div>
  );
}
