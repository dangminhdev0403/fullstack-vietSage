import { auth } from "@/auth";

import { ScannerRestoreForm } from "./scanner-restore-form";

export const dynamic = "force-dynamic";

export default async function ScannerRestorePage() {
  const session = await auth();
  return <ScannerRestoreForm hasBrowserSession={Boolean(session?.user?.id && !session.authError)} />;
}
