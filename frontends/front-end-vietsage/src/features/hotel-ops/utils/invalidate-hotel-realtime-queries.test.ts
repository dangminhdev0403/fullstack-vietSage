import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { QueryClient } from "@tanstack/react-query";
import * as queryResource from "@dangminhdev04032005/query-resource";
import type { folioListResource as FolioListResource } from "../../billing/resources/folio-list-resource";
import type { folioPreviewResource as FolioPreviewResource } from "../../billing/resources/folio-preview-resource";
import type { groupFoliosResource as GroupFoliosResource } from "../../billing/resources/group-folios-resource";
import type { revenueBookResource as RevenueBookResource } from "../../hotel-reports/resources/revenue-book-resource";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadModule(url: URL, dependencies: Record<string, unknown>): Record<string, unknown> {
  const source = readFileSync(url, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.deepEqual(compiled.diagnostics, []);
  const mod = { exports: {} as Record<string, unknown> };
  runInNewContext(compiled.outputText, {
    module: mod,
    exports: mod.exports,
    require: (id: string) => {
      assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
  }, { filename: fileURLToPath(url) });
  return mod.exports;
}

const folioListResource = loadModule(
  new URL("../../billing/resources/folio-list-resource.ts", import.meta.url),
  {
    "@dangminhdev04032005/query-resource": queryResource,
    "../repositories/folio-list-repository": {
      folioListRepository: { list: () => { throw new Error("No HTTP expected in cache tests"); } },
    },
  },
).folioListResource as typeof FolioListResource;

const folioPreviewResource = loadModule(
  new URL("../../billing/resources/folio-preview-resource.ts", import.meta.url),
  {
    "@dangminhdev04032005/query-resource": queryResource,
    "../repositories/folio-preview-repository": {
      folioPreviewRepository: { load: () => { throw new Error("No HTTP expected in cache tests"); } },
    },
  },
).folioPreviewResource as typeof FolioPreviewResource;

const groupFoliosResource = loadModule(
  new URL("../../billing/resources/group-folios-resource.ts", import.meta.url),
  {
    "@dangminhdev04032005/query-resource": queryResource,
    "../repositories/group-folios-repository": {
      listGroupFolios: () => { throw new Error("No HTTP expected in cache tests"); },
    },
  },
).groupFoliosResource as typeof GroupFoliosResource;

const revenueBookResource = loadModule(
  new URL("../../hotel-reports/resources/revenue-book-resource.ts", import.meta.url),
  {
    "@dangminhdev04032005/query-resource": queryResource,
    "../repositories/revenue-book-repository": {
      revenueBookRepository: { list: () => { throw new Error("No HTTP expected in cache tests"); } },
    },
  },
).revenueBookResource as typeof RevenueBookResource;

const noopResource = {
  bind: () => ({
    invalidate: async () => {},
    queries: Object.fromEntries(
      ["list", "allRooms", "plan", "detail", "marketplaceOrders", "inventoryGrid", "simulatedBookings"]
        .map((name) => [name, { invalidateAll: async () => {} }]),
    ),
  }),
};
const resourceImports = {
  "../resources/request-queue-resource": "requestQueueResource",
  "../resources/staff-rooms-resource": "staffRoomsResource",
  "../resources/owner-rooms-resource": "ownerRoomsResource",
  "../resources/owner-room-types-resource": "ownerRoomTypesResource",
  "../resources/room-plan-resource": "roomPlanResource",
  "../resources/hotel-messages-resource": "hotelMessagesResource",
  "@/features/local-partners/resources/local-partners-resource": "localPartnersResource",
  "@/features/channel-manager/api/channel-manager.resource": "channelManagerResource",
  "@/features/housekeeping/resources/housekeeping-resource": "housekeepingResource",
};
const { invalidateHotelRealtimeQueries } = loadModule(
  new URL("./invalidate-hotel-realtime-queries.ts", import.meta.url),
  {
    ...Object.fromEntries(Object.entries(resourceImports).map(([id, name]) => [id, { [name]: noopResource }])),
    "@/features/billing/resources/folio-list-resource": { folioListResource },
    "@/features/billing/resources/folio-preview-resource": { folioPreviewResource },
    "@/features/billing/resources/group-folios-resource": { groupFoliosResource },
    "@/features/hotel-reports/resources/revenue-book-resource": { revenueBookResource },
  },
) as { invalidateHotelRealtimeQueries: (client: QueryClient, hotelId: string) => Promise<void> };

test("hotel changes invalidate every cached folio filter and page for only that hotel", async () => {
  const client = new QueryClient();
  try {
    const first = folioListResource.bind({ hotelId: "hotel-1" }).infiniteQueries.list.options({ q: "", limit: 25 }).queryKey;
    const filtered = folioListResource.bind({ hotelId: "hotel-1" }).infiniteQueries.list.options({ q: "101", limit: 25, exactStatus: "OPEN" }).queryKey;
    const otherHotel = folioListResource.bind({ hotelId: "hotel-2" }).infiniteQueries.list.options({ q: "", limit: 25 }).queryKey;
    const pages = {
      pages: [1, 2].map((page) => ({
        page,
        limit: 25,
        total: 50,
        items: [{
          id: `folio-${page}`,
          status: "OPEN",
          subtotal: 100000,
          tax: 0,
          discount: 0,
          total: 100000,
          itemCount: 1,
        }],
      })),
      pageParams: [1, 2],
    };
    for (const key of [first, filtered, otherHotel]) client.setQueryData(key, pages);

    await invalidateHotelRealtimeQueries(client, "hotel-1");

    assert.equal(client.getQueryState(first)?.isInvalidated, true);
    assert.equal(client.getQueryState(filtered)?.isInvalidated, true);
    assert.equal(client.getQueryState(otherHotel)?.isInvalidated, false);
    assert.equal(client.getQueryData(first), pages, "invalidation retains loaded pages until refetch");
  } finally {
    client.clear();
  }
});

test("a missing hotel leaves cached folios untouched", async () => {
  const client = new QueryClient();
  try {
    const key = folioListResource.bind({ hotelId: "hotel-1" }).infiniteQueries.list.options({ q: "", limit: 25 }).queryKey;
    client.setQueryData(key, { pages: [], pageParams: [] });
    await invalidateHotelRealtimeQueries(client, "");
    assert.equal(client.getQueryState(key)?.isInvalidated, false);
  } finally {
    client.clear();
  }
});

test("hotel changes invalidate revenue book, folio preview, and group folios for only that hotel", async () => {
  const client = new QueryClient();
  try {
    const revDefault = revenueBookResource.bind({ hotelId: "hotel-1" }).queries.list.options({}).queryKey;
    const revFiltered = revenueBookResource.bind({ hotelId: "hotel-1" }).queries.list.options({ from: "2027-01-01", to: "2027-01-02" }).queryKey;
    const revOther = revenueBookResource.bind({ hotelId: "hotel-2" }).queries.list.options({}).queryKey;
    const preview1 = folioPreviewResource.bind({ hotelId: "hotel-1" }).queries.detail.options("folio-1").queryKey;
    const previewOther = folioPreviewResource.bind({ hotelId: "hotel-2" }).queries.detail.options("folio-1").queryKey;
    const group1 = groupFoliosResource.bind({ hotelId: "hotel-1" }).queries.list.options("code:GRP-1").queryKey;
    const groupOther = groupFoliosResource.bind({ hotelId: "hotel-2" }).queries.list.options("code:GRP-1").queryKey;

    for (const key of [revDefault, revFiltered, revOther, preview1, previewOther, group1, groupOther]) {
      client.setQueryData(key as readonly unknown[], { ok: true });
    }

    await invalidateHotelRealtimeQueries(client, "hotel-1");

    assert.equal(client.getQueryState(revDefault)?.isInvalidated, true);
    assert.equal(client.getQueryState(revFiltered)?.isInvalidated, true);
    assert.equal(client.getQueryState(preview1)?.isInvalidated, true);
    assert.equal(client.getQueryState(group1)?.isInvalidated, true);
    assert.equal(client.getQueryState(revOther)?.isInvalidated, false);
    assert.equal(client.getQueryState(previewOther)?.isInvalidated, false);
    assert.equal(client.getQueryState(groupOther)?.isInvalidated, false);
  } finally {
    client.clear();
  }
});
