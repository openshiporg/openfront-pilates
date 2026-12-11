import { publicSignupsAllowed } from "@/lib/public-signup";
import LoginReturn from "@/features/storefront/modules/account/components/login-return";
import { getStorefrontConfig } from "@/features/storefront/lib/data/studio-settings";

export default async function Default() {
  const terms = (await getStorefrontConfig())?.participationTerms;
  return <LoginReturn allowSignup={publicSignupsAllowed()} terms={terms?.acceptanceRequired ? { policyId: terms.policyId, version: terms.version } : null} />;
}
