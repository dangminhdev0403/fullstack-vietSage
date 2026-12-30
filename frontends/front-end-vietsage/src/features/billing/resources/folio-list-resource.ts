import {
  createResource,
  defineInfiniteQuery,
  type ResourceInfiniteQueryContext,
} from "@dangminhdev04032005/query-resource";

import type { BillingPage, FolioListItem, FolioStatus } from "../types/billing-contract";
import { folioListRepository, type FolioListInput } from "../repositories/folio-list-repository";

type Scope = { hotelId: string };
type FolioListQueryInput = Readonly<{
  q: string;
  exactStatus?: FolioStatus;
  limit: number;
}>;

export const folioListResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "billing-folio-list",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  infiniteQueries: {
    list: defineInfiniteQuery({
      inputKey: (input: FolioListQueryInput) => [input],
      initialPageParam: 1,
      getNextPageParam: (page: BillingPage<FolioListItem>) => {
        const pageCount = Math.ceil(page.total / page.limit);
        return page.page < pageCount ? page.page + 1 : undefined;
      },
      queryFn: ({ scope, input, pageParam, signal }: ResourceInfiniteQueryContext<
        Scope,
        FolioListQueryInput,
        number
      >) =>
        folioListRepository.list(
          scope.hotelId,
          {
            ...input,
            page: pageParam,
          } satisfies FolioListInput,
          signal,
        ),
    }),
  },
});
