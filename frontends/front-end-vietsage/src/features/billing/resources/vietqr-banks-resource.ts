import { createResource, defineQuery, type ResourceQueryContext } from "@dangminhdev04032005/query-resource";
import { vietQrBanksRepository } from "../repositories/vietqr-banks-repository";
import type { VietQrBankOption } from "../utils/vietqr-banks";

export const vietQrBanksResource = createResource<Record<string, never>>()({
  namespace: ["vietsage"],
  name: "vietqr-banks",
  scopeKey: () => [],
  queries: {
    list: defineQuery({
      inputKey: () => ["v3"],
      queryFn: ({ signal }: ResourceQueryContext<Record<string, never>, void>): Promise<VietQrBankOption[]> =>
        vietQrBanksRepository.list(signal),
    }),
  },
});
