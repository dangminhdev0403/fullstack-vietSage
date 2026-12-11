import { OwnerRoomsQrExportClient } from "@/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/room-management/qr-export/qr-export-client";

type PageProps = { params: Promise<{ hotelId: string }> };

export const dynamic = "force-dynamic";

export default async function FrontdeskRoomsQrExportPage({ params }: PageProps) {
  const { hotelId } = await Promise.resolve(params);

  return <OwnerRoomsQrExportClient hotelId={hotelId} />;
}
