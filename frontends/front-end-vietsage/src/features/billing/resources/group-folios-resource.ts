import { createResource, defineQuery, type ResourceQueryContext } from "@dangminhdev04032005/query-resource";
import { listGroupFolios } from "../repositories/group-folios-repository";

type Scope = { hotelId: string };

export const groupFoliosResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "billing-group-folios",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    list: defineQuery({
      inputKey: (groupKey: string) => [groupKey],
      queryFn: ({ scope, input, signal }: ResourceQueryContext<Scope, string>) =>
        listGroupFolios(scope.hotelId, input, signal),
    }),
  },
});
