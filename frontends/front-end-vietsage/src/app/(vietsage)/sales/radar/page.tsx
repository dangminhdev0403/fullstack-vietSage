import { RadarWorkspace } from "@/features/vietradar/components/radar-workspace";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";

export const metadata = { title: "VietRadar | VietSage" };

export default async function SalesRadarPage() {
  const { id, activeRole, permissions } =
    await loadServerWorkspaceContext("/sales/radar");
  return (
    <RadarWorkspace
      userId={id}
      role={activeRole.code}
      canManage={permissions.includes("platform.radar.manage")}
    />
  );
}
