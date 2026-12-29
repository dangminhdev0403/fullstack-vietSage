import StaffHotelBreakfastPage from "@/app/(vietsage)/hotels/[hotelId]/breakfast/page";

type PageProps = {
  params: Promise<{ hotelId: string }>;
};

export const dynamic = "force-dynamic";

export default async function OwnerHotelBreakfastPage({ params }: PageProps) {
  return <StaffHotelBreakfastPage params={params} baseRoutePrefix="/owner/hotels" />;
}
