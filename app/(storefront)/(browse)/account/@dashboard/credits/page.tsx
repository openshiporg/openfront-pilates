import AccountCreditsPage from "@/features/storefront/screens/AccountCreditsPage";
import { accountMetadata } from "@/features/storefront/lib/account-metadata";

export function generateMetadata() {
  return accountMetadata("Credits");
}

export default AccountCreditsPage;
