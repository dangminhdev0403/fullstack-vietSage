import { requestInternalApi } from "@/core/http/internal-api-client";
import type {
  CreateServiceCategoryInput, UpdateServiceCategoryInput,
  CreateServiceItemInput, UpdateServiceItemInput,
  HotelOpsPage, HotelServiceCategory, HotelServiceItem,
  ListServiceCategoriesQuery, ListServiceItemsQuery,
} from "../types/hotel-ops-contract";

export type ServiceCatalogScope = { hotelId: string; surface: "owner" | "hotel-ops" };
export type SaveServiceCategoryInput = { id?: string; input: CreateServiceCategoryInput | UpdateServiceCategoryInput };
export type SaveServiceItemInput = { id?: string; input: CreateServiceItemInput | UpdateServiceItemInput };
function catalogPath(scope: ServiceCatalogScope, kind: "service-categories" | "service-items", id?: string) {
  return `/api/${scope.surface}/hotels/${encodeURIComponent(scope.hotelId)}/${kind}${id ? `/${encodeURIComponent(id)}` : ""}`;
}
function withQuery(path: string, query?: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}
export const serviceCatalogRepository = {
  async categories(scope: ServiceCatalogScope, signal?: AbortSignal) {
    return (await requestInternalApi<{ items: HotelServiceCategory[] }>(catalogPath(scope, "service-categories"), { method: "GET", signal })).items;
  },
  async items(scope: ServiceCatalogScope, signal?: AbortSignal) {
    return (await requestInternalApi<{ items: HotelServiceItem[] }>(catalogPath(scope, "service-items"), { method: "GET", signal })).items;
  },
  categoriesPage(scope: ServiceCatalogScope, query?: ListServiceCategoriesQuery, signal?: AbortSignal) {
    return requestInternalApi<HotelOpsPage<HotelServiceCategory>>(
      withQuery(catalogPath(scope, "service-categories"), {
        page: query?.page,
        limit: query?.limit,
        status: query?.status,
        q: query?.q?.trim() || undefined,
      }),
      { method: "GET", signal },
    );
  },
  itemsPage(scope: ServiceCatalogScope, query?: ListServiceItemsQuery, signal?: AbortSignal) {
    return requestInternalApi<HotelOpsPage<HotelServiceItem>>(
      withQuery(catalogPath(scope, "service-items"), {
        page: query?.page,
        limit: query?.limit,
        status: query?.status,
        categoryId: query?.categoryId || undefined,
        q: query?.q?.trim() || undefined,
      }),
      { method: "GET", signal },
    );
  },
  saveCategory(scope: ServiceCatalogScope, { id, input }: SaveServiceCategoryInput) {
    return requestInternalApi<HotelServiceCategory>(catalogPath(scope, "service-categories", id), { method: id ? "PATCH" : "POST", body: input });
  },
  saveItem(scope: ServiceCatalogScope, { id, input }: SaveServiceItemInput) {
    return requestInternalApi<HotelServiceItem>(catalogPath(scope, "service-items", id), { method: id ? "PATCH" : "POST", body: input });
  },
};
