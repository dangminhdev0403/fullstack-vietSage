import { permanentRedirect } from "next/navigation";

const LEGACY_PROPERTY_SLUG_MAP: Record<string, string> = {
  "c317c0ee-e846-472a-a5ec-a74b8e0f7226": "a21-hotel",
  "329cc85d-4eb7-4255-90b3-80690e8de618": "vietsage-hotel",
};

export default async function LegacyPropertyRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const resolvedSearch = await searchParams;
  const targetSlug = LEGACY_PROPERTY_SLUG_MAP[id] ?? id;

  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(resolvedSearch)) {
    if (typeof value === "string") {
      qs.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        qs.append(key, item);
      }
    }
  }
  const querySuffix = qs.toString() ? `?${qs.toString()}` : "";
  permanentRedirect(`/hotels/${encodeURIComponent(targetSlug)}${querySuffix}`);
}
