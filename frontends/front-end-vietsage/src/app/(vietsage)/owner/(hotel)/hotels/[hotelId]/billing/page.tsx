import { BillingTabSwitcher } from "./billing-tab-switcher";

type PageProps = {
  params: Promise<{ hotelId: string }>;
};

export const dynamic = "force-dynamic";

export default async function OwnerBillingPage({ params }: PageProps) {
  const { hotelId } = await Promise.resolve(params);

  return <BillingTabSwitcher hotelId={hotelId} />;
}
