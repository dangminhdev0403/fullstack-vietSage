import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { WorkspaceProfileProvider } from "@/features/workspace/components/workspace-profile-context";
import { WorkspaceShell } from "@/features/workspace/components/workspace-shell";
import {
  buildWorkspaceNavigation,
  getWorkspaceDefinition,
} from "@/features/workspace/config/workspace-registry";
import { canAccessPathByRoles } from "@/libs/rbac";
import { requireRefreshableServerSession } from "@/libs/server-session-tokens";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { AuthRefreshGate } from "../_components/auth-refresh-gate";

export default async function SalesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const path = "/sales/radar";
  const session = await requireRefreshableServerSession(path, "sales-layout");
  const { activeRole, permissions, fullName } =
    await loadServerWorkspaceContext(path);
  if (
    !canAccessPathByRoles([activeRole.code], path) ||
    !permissions.includes("platform.radar.view")
  ) {
    notFound();
  }
  const persona =
    activeRole.code === "SUPER_ADMIN" ? "platform_admin" : "platform_sales";

  return (
    <AuthRefreshGate accessTokenExpiresAt={session.accessTokenExpiresAt}>
      <WorkspaceProfileProvider
        profileName={fullName}
        permissions={permissions}
      >
        <WorkspaceShell
          definition={getWorkspaceDefinition(persona)}
          navItems={buildWorkspaceNavigation({ persona, permissions })}
          contextLabel={activeRole.name}
        >
          {children}
        </WorkspaceShell>
      </WorkspaceProfileProvider>
    </AuthRefreshGate>
  );
}
