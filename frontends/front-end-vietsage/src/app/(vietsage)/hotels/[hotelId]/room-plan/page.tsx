import StaffRoomsPage from "../rooms/page";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ hotelId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function StaffRoomPlanPage({
  params,
  searchParams,
}: PageProps) {
  return (
    <StaffRoomsPage
      params={params}
      searchParams={searchParams}
      lockedView="tape-chart"
    />
  );
}
