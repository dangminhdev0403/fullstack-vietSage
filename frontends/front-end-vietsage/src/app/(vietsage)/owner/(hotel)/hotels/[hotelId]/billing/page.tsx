import { redirect } from "next/navigation";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<{ tab?: string }>;
};

export const dynamic = "force-dynamic";

export default async function OwnerBillingPage({ params, searchParams }: PageProps) {
  const { hotelId } = await Promise.resolve(params);
  const resolvedSearchParams = searchParams ? await Promise.resolve(searchParams) : {};
  const rawTab = resolvedSearchParams.tab?.trim().toLowerCase();
  const targetTab = rawTab === "saas" ? "saas" : "deposits";

  redirect(`/owner/hotels/${encodeURIComponent(hotelId)}/reports?tab=${targetTab}`);
}
