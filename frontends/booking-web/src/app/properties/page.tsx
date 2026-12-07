import { permanentRedirect } from "next/navigation";

export default function LegacyPropertiesIndexPage() {
  permanentRedirect("/hotels");
}
