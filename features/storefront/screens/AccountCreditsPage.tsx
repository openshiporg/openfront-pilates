import { notFound } from "next/navigation";
import Link from "next/link";
import { Ticket } from "lucide-react";
import { getUser } from "@/features/storefront/lib/data/user";
import { getMyCredits, getMyFees } from "@/features/storefront/lib/data/packs";
import { getStorefrontConfig } from "@/features/storefront/lib/data/studio-settings";
import { payFeeAction } from "@/features/storefront/lib/actions/packs";
import { Banner, EmptyState } from "@/features/storefront/modules/common/ui";
import SubmitButton from "@/features/storefront/modules/common/submit-button";
import { formatMinorUnits } from "@/features/platform/lib/currency";
import { humanizeLabel } from "@/features/storefront/lib/presentation";

const KINDS: Array<[string, string]> = [["group", "Classes"], ["private", "Privates"], ["duet", "Duets"]];
const GRANT_TONE: Record<string, string> = { active: "ok", exhausted: "neutral", expired: "neutral", revoked: "bad" };
const FEE_KIND: Record<string, string> = { late_cancel: "Late-cancel fee", no_show: "No-show fee" };

export default async function AccountCreditsPage({ searchParams }: { searchParams?: Promise<{ notice?: string; error?: string }> }) {
  const user = await getUser();
  if (!user) notFound();
  const resolved = searchParams ? await searchParams : undefined;
  const [credits, fees, config] = await Promise.all([getMyCredits(), getMyFees(user.id).catch(() => []), getStorefrontConfig()]);
  const zone = config?.timezone || "UTC";
  const day = (value?: string | null) => (value ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: zone }).format(new Date(value)) : "");
  const owed = fees.filter((fee) => fee.status === "owed" || fee.status === "assessed");
  const grants = credits?.grants ?? [];
  const names = new Map(grants.map((grant) => [grant.id, grant.name]));

  return (
    <>
      <div className="sf-row" data-between>
        <h1 className="sf-h2">Credits</h1>
        <Link href="/pricing" className="sf-btn" data-variant="accent" data-size="sm">Buy a pack</Link>
      </div>

      {resolved?.notice ? <Banner tone="ok">{String(resolved.notice).slice(0, 200)}</Banner> : null}
      {resolved?.error ? <Banner tone="bad">{String(resolved.error).slice(0, 300)}</Banner> : null}

      {owed.length ? (
        <section className="sf-stack" aria-labelledby="fees-owed">
          <h2 id="fees-owed" className="sf-h3">Fees to pay</h2>
          <Banner tone="warn">You can’t book while a fee is owed. Paying charges the card saved on your account.</Banner>
          <div className="sf-bookings">
            {owed.map((fee) => (
              <article key={fee.id} className="sf-booking" data-plain>
                <div className="sf-booking-body">
                  <div className="sf-titleline"><h3>{FEE_KIND[fee.kind] ?? "Fee"} · {formatMinorUnits(fee.amount, fee.currencyCode)}</h3><span className="sf-state" data-tone="bad">Owed</span></div>
                  <p>{day(fee.createdAt)}{fee.failureMessage ? ` · ${fee.failureMessage}` : ""}</p>
                </div>
                <div className="sf-booking-side">
                  <form action={payFeeAction}><input type="hidden" name="feeId" value={fee.id} /><SubmitButton size="sm" pendingLabel="Paying…">Pay now</SubmitButton></form>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="sf-stack" aria-labelledby="balances">
        <h2 id="balances" className="sf-h3">Balance</h2>
        <dl className="sf-facts">
          {KINDS.map(([kind, label]) => {
            const balance = credits?.balances?.[kind];
            return (
              <div key={kind}>
                <dt>{label}</dt>
                <dd>{balance?.unlimited ? "Unlimited" : `${balance?.remaining ?? 0} credit${balance?.remaining === 1 ? "" : "s"}`}{balance?.nextExpiry ? ` · next expiry ${day(balance.nextExpiry)}` : ""}</dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="sf-stack" aria-labelledby="grants">
        <h2 id="grants" className="sf-h3">Packs and allowances</h2>
        {grants.length ? (
          <div className="sf-bookings">
            {grants.map((grant) => (
              <article key={grant.id} className="sf-booking" data-plain data-muted={grant.state !== "active" || undefined}>
                <div className="sf-booking-body">
                  <div className="sf-titleline"><h3>{grant.name}</h3><span className="sf-state" data-tone={GRANT_TONE[grant.state] ?? "neutral"}>{humanizeLabel(grant.state)}</span></div>
                  <p>{grant.remaining === -1 ? "Unlimited" : `${grant.remaining} of ${grant.quantity} left`} · {humanizeLabel(grant.kind)}</p>
                  <p className="sf-meta">{grant.expiresAt ? `${grant.state === "expired" ? "Expired" : "Expires"} ${day(grant.expiresAt)}` : "Expiry starts on your first booking"}</p>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Ticket aria-hidden="true" />} title="No credits yet" action={<Link href="/pricing" className="sf-btn" data-variant="secondary" data-size="sm">See prices</Link>} />
        )}
      </section>

      {credits?.ledger?.length ? (
        <section className="sf-stack" aria-labelledby="ledger">
          <h2 id="ledger" className="sf-h3">History</h2>
          <dl className="sf-facts">
            {credits.ledger.map((entry) => (
              <div key={entry.id}>
                <dt>{day(entry.createdAt)}</dt>
                <dd>{entry.delta > 0 ? `+${entry.delta}` : entry.delta} · {humanizeLabel(entry.kind)}{entry.grantId && names.get(entry.grantId) ? ` · ${names.get(entry.grantId)}` : ""}{entry.reason ? ` · ${entry.reason}` : ""}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {fees.some((fee) => !owed.includes(fee)) ? (
        <section className="sf-stack" aria-labelledby="fee-history">
          <h2 id="fee-history" className="sf-h3">Past fees</h2>
          <dl className="sf-facts">
            {fees.filter((fee) => !owed.includes(fee)).map((fee) => (
              <div key={fee.id}><dt>{day(fee.createdAt)}</dt><dd>{FEE_KIND[fee.kind] ?? "Fee"} · {formatMinorUnits(fee.amount, fee.currencyCode)} · {humanizeLabel(fee.status)}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}
    </>
  );
}
