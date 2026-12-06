import StaffBillingPage from "@/app/(vietsage)/hotels/[hotelId]/billing/page";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams: Promise<{
    tab?: string;
    folioPage?: string;
    folioQuery?: string;
    folioStatus?: string;
    folioId?: string;
    folio?: string;
    stayId?: string;
    stay?: string;
    roomId?: string;
    roomNumber?: string;
    room?: string;
  }>;
};

export default async function OwnerHotelCheckoutPage({
  params,
  searchParams,
}: PageProps) {
  return <StaffBillingPage params={params} searchParams={searchParams} />;
}
