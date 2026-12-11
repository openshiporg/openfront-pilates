import { gql } from "graphql-request";
import { studioClient } from "@/features/storefront/lib/config";
import { getAuthHeaders } from "./cookies";

export type ClassPackRow = {
  id: string; name: string; description: string; kind: string; quantity: number; price: number;
  validDays: number; introOnly: boolean; firstTimersOnly: boolean; activatesOn: string;
};

/** The studio's packs and intro offers on sale, in the studio's own order. */
export async function getClassPacks(): Promise<ClassPackRow[]> {
  const { storefrontOrganization } = await studioClient.request<{ storefrontOrganization: string | null }>(gql`query StorefrontPackOrganization { storefrontOrganization }`);
  if (!storefrontOrganization) return [];
  const result = await studioClient.request<{ classPacks: ClassPackRow[] }>(gql`
    query StorefrontClassPacks($organizationId: ID!) {
      classPacks(where: { organization: { id: { equals: $organizationId } }, isActive: { equals: true } }, orderBy: [{ sortOrder: asc }, { price: asc }], take: 100) {
        id name description kind quantity price validDays introOnly firstTimersOnly activatesOn
      }
    }
  `, { organizationId: storefrontOrganization });
  return result.classPacks;
}

export type CreditBalance = { remaining: number; unlimited: boolean; nextExpiry: string | null };
export type CreditGrantRow = { id: string; source: string; kind: string; quantity: number; remaining: number; validFrom: string; expiresAt: string | null; activatesOnFirstBooking: boolean; state: string; name: string };
export type CreditLedgerRow = { id: string; kind: string; delta: number; balanceAfter: number; createdAt: string; reason: string | null; grantId: string | null; bookingId: string | null };
export type MyCredits = { balances: Record<string, CreditBalance>; grants: CreditGrantRow[]; ledger: CreditLedgerRow[] };

/** The signed-in client's credits by kind, each grant with its expiry, and the ledger. */
export async function getMyCredits(): Promise<MyCredits | null> {
  const headers = await getAuthHeaders();
  if (!Object.keys(headers).length) return null;
  try {
    const result = await studioClient.request<{ myCredits: MyCredits }>(gql`query StorefrontMyCredits { myCredits }`, {}, headers);
    return result.myCredits;
  } catch {
    return null;
  }
}

export type FeeRow = { id: string; kind: string; amount: number; currencyCode: string; status: string; failureMessage: string; createdAt: string };

/** Late-cancel and no-show fees on the signed-in client's own account, newest first. */
export async function getMyFees(userId: string): Promise<FeeRow[]> {
  const result = await studioClient.request<{ fees: FeeRow[] }>(gql`
    query StorefrontMyFees($userId: ID!) {
      fees(where: { member: { user: { id: { equals: $userId } } } }, orderBy: [{ createdAt: desc }], take: 50) {
        id kind amount currencyCode status failureMessage createdAt
      }
    }
  `, { userId }, await getAuthHeaders());
  return result.fees;
}
