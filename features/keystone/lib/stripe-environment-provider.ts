/**
 * The Stripe provider record that onboarding creates takes its credentials from the environment,
 * so it counts as installed whenever STRIPE_SECRET_KEY is set: adding the key to a running studio
 * turns card payments on with no second switch and no database edit.
 *
 * Two admissions: `installedPaymentProviderWhere` admits NEW charges (checkout, counter card
 * sales, plan changes) and is off when STRIPE_ENABLED=false. `reconciliationPaymentProviderWhere`
 * admits verification and reconciliation of obligations that already exist at the provider
 * (signed webhooks, refunds, subscription status), which must keep working after new checkout is
 * switched off while its credentials remain.
 */
function environmentProviderWhere(requireNewCharges: boolean) {
  if (!process.env.STRIPE_SECRET_KEY?.trim() || (requireNewCharges && !newPaymentChargesEnabled())) {
    return { isInstalled: { equals: true } };
  }
  // With several organizations in one database, only the storefront's own uses the environment key.
  const organizationId = process.env.STOREFRONT_ORGANIZATION_ID?.trim();
  return { OR: [
    { isInstalled: { equals: true } },
    { code: { equals: 'pp_stripe' }, adapterKey: { equals: 'stripe' }, ...(organizationId ? { organization: { id: { equals: organizationId } } } : {}) },
  ] };
}

export function installedPaymentProviderWhere() {
  return environmentProviderWhere(true);
}

export function reconciliationPaymentProviderWhere() {
  return environmentProviderWhere(false);
}

/**
 * New card charges are on whenever a Stripe secret key is configured. A deployment can switch
 * them off with STRIPE_ENABLED=false (reconciliation of existing obligations keeps working).
 */
export function newPaymentChargesEnabled() {
  return Boolean(process.env.STRIPE_SECRET_KEY) && process.env.STRIPE_ENABLED?.trim().toLowerCase() !== 'false';
}
