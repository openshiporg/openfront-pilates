import type { Metadata } from "next";
import OrderConfirmedPage from "@/features/storefront/screens/OrderConfirmedPage";

export const metadata: Metadata = {
  title: "Order confirmation",
  robots: { index: false, follow: false },
};

export default async function Page(props: { searchParams: Promise<{ session_id?: string; kind?: string }> }) {
  const { session_id, kind } = await props.searchParams;
  return <OrderConfirmedPage sessionId={session_id} kind={kind} />;
}
