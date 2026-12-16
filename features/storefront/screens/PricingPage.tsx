import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/features/storefront/modules/common/page-head";
import { ArrowLink, Banner, EmptyState } from "@/features/storefront/modules/common/ui";
import SubmitButton from "@/features/storefront/modules/common/submit-button";
import { getClassPacks, type ClassPackRow } from "@/features/storefront/lib/data/packs";
import { getStorefrontConfig } from "@/features/storefront/lib/data/studio-settings";
import { getUser } from "@/features/storefront/lib/data/user";
import { redirectToPackCheckout } from "@/features/storefront/lib/actions/packs";
import { formatMinorUnits } from "@/features/platform/lib/currency";
import { contactPath } from "@/features/storefront/lib/contact-config";

export const metadata: Metadata = {
  title: "Prices",
  description: "Intro offers and class packs, with what each includes and how long it lasts.",
};

const KIND: Record<string, string> = { group: "class", private: "private session", duet: "duet session" };

function validity(pack: ClassPackRow) {
  const days = pack.validDays;
  const span = days % 30 === 0 && days >= 60 ? `${days / 30} months` : `${days} days`;
  return `Valid ${span} from ${pack.activatesOn === "first_booking" ? "your first booking" : "purchase"}`;
}

function PackCard({ pack, currencyCode, signedIn, salesOpen }: { pack: ClassPackRow; currencyCode: string; signedIn: boolean; salesOpen: boolean }) {
  const unit = KIND[pack.kind] ?? "session";
  const each = pack.quantity > 1 ? formatMinorUnits(Math.round(pack.price / pack.quantity), currencyCode) : null;
  return (
    <article className="sf-plan">
      <div className="sf-plan-head">
        <h3>{pack.name}</h3>
        <p className="sf-meta">{pack.quantity} {unit}{pack.quantity === 1 ? "" : pack.kind === "group" ? "es" : "s"}{each ? ` · ${each} each` : ""}</p>
      </div>
      <p className="sf-price"><strong>{formatMinorUnits(pack.price, currencyCode)}</strong></p>
      <ul className="sf-stack" data-gap="sm">
        <li className="sf-meta">{validity(pack)}</li>
        {pack.introOnly ? <li className="sf-meta">New clients only, once per person</li> : null}
        {pack.description ? <li className="sf-meta">{pack.description}</li> : null}
      </ul>
      {!salesOpen || pack.price < 50 ? (
        <Link href={contactPath("membership", "/pricing")} className="sf-btn" data-variant="secondary">Buy at the front desk</Link>
      ) : signedIn ? (
        <form action={redirectToPackCheckout}>
          <input type="hidden" name="classPackId" value={pack.id} />
          <SubmitButton variant="accent" block pendingLabel="Opening checkout…">Buy {pack.name}</SubmitButton>
        </form>
      ) : (
        <Link href="/account?returnTo=%2Fpricing" className="sf-btn" data-variant="accent">Sign in to buy</Link>
      )}
    </article>
  );
}

export async function PricingPage({ searchParams }: { searchParams?: Promise<{ error?: string | string[] }> } = {}) {
  const resolved = searchParams ? await searchParams : undefined;
  const error = typeof resolved?.error === "string" ? resolved.error.slice(0, 300) : null;
  const [catalog, config, user] = await Promise.all([getClassPacks().catch(() => null), getStorefrontConfig().catch(() => null), getUser()]);
  const packs = catalog ?? [];
  const currencyCode = config?.currencyCode || "USD";
  const salesOpen = config?.salesOpen !== false;
  const intro = packs.filter((pack) => pack.introOnly);
  const groups: Array<[string, ClassPackRow[]]> = [
    ["Class packs", packs.filter((pack) => !pack.introOnly && pack.kind === "group")],
    ["Private sessions", packs.filter((pack) => !pack.introOnly && pack.kind === "private")],
    ["Duet sessions", packs.filter((pack) => !pack.introOnly && pack.kind === "duet")],
  ];
  return (
    <div className="sf-page">
      <div className="sf-wrap">
        <PageHead title="Prices" aside={<ArrowLink href="/memberships" size="sm">Monthly memberships</ArrowLink>} />
        <div className="sf-stack" data-gap="lg">
          {error ? <Banner tone="bad" action={<Link href={contactPath("membership", "/pricing")} className="sf-link">Contact the studio</Link>}>{error}</Banner> : null}
          {!catalog ? (
            <Banner tone="warn" action={<a href="/pricing" className="sf-link">Retry</a>}>We couldn’t load class packs. Check again before buying.</Banner>
          ) : !packs.length ? (
            <EmptyState headingLevel={2} title="No packs on sale online" action={<ArrowLink href="/memberships">See memberships</ArrowLink>}>The front desk sells class packs in person.</EmptyState>
          ) : null}
          {intro.length ? (
            <section className="sf-stack" aria-labelledby="intro-heading">
              <h2 id="intro-heading" className="sf-h2">New here</h2>
              <div className="sf-plans" data-count={intro.length >= 3 ? "many" : intro.length}>{intro.map((pack) => <PackCard key={pack.id} pack={pack} currencyCode={currencyCode} signedIn={Boolean(user)} salesOpen={salesOpen} />)}</div>
            </section>
          ) : null}
          {groups.filter(([, rows]) => rows.length).map(([title, rows]) => (
            <section key={title} className="sf-stack" aria-label={title}>
              <h2 className="sf-h2">{title}</h2>
              <div className="sf-plans" data-count={rows.length >= 3 ? "many" : rows.length}>{rows.map((pack) => <PackCard key={pack.id} pack={pack} currencyCode={currencyCode} signedIn={Boolean(user)} salesOpen={salesOpen} />)}</div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
