import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const React = require("react");
const ts = require("typescript");

const __currentFile = fileURLToPath(import.meta.url);
const __currentDir = path.dirname(__currentFile);
const workspaceClientPath = path.resolve(
  __currentDir,
  "staff-billing-workspace-client.tsx",
);

function findNodes(node: unknown, predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean): React.ReactElement<Record<string, unknown>>[] {
  const results: React.ReactElement<Record<string, unknown>>[] = [];
  function walk(curr: unknown): void {
    if (!curr || typeof curr !== "object") return;
    if (Array.isArray(curr)) {
      for (const item of curr) walk(item);
      return;
    }
    if (React.isValidElement(curr)) {
      const el = curr as React.ReactElement<Record<string, unknown>>;
      if (predicate(el)) results.push(el);
      if (el.props && "children" in el.props) {
        walk(el.props.children);
      }
    }
  }
  walk(node);
  return results;
}

function getText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getText).join("");
  if (React.isValidElement(node)) {
    const props = (node as React.ReactElement<Record<string, unknown>>).props;
    return getText(props.children);
  }
  return "";
}

function createWorkspaceHarness(options: {
  pathname: string;
  searchParamsString?: string;
  workspacePath?: string;
  invoiceBasePath?: string;
}) {
  const source = readFileSync(workspaceClientPath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    reportDiagnostics: true,
  });
  assert.deepEqual(compiled.diagnostics, []);

  const replaceCalls: Array<{ url: string; opts: unknown }> = [];
  const pushCalls: string[] = [];
  let fetchNextPageCalls = 0;
  const stateSlots: unknown[] = [];
  let stateCursor = 0;

  const currentSearch = options.searchParamsString ?? "";

  const reactMock = {
    ...React,
    useState<T>(init: T | (() => T)) {
      const idx = stateCursor++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof init === "function" ? (init as () => T)() : init;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        stateSlots[idx] =
          typeof next === "function"
            ? (next as (prev: T) => T)(stateSlots[idx] as T)
            : next;
      };
      return [stateSlots[idx] as T, setState] as const;
    },
    useEffect() {},
    useRef<T>(init: T) {
      const idx = stateCursor++;
      if (!(idx in stateSlots)) stateSlots[idx] = { current: init };
      return stateSlots[idx] as { current: T };
    },
    useMemo<T>(factory: () => T) {
      return factory();
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T) {
      return fn;
    },
  };

  const jsxRuntime = require("react/jsx-runtime");
  const mod = { exports: {} as Record<string, unknown> };
  const fakeRequire = (id: string) => {
    if (id === "react") return reactMock;
    if (id === "react/jsx-runtime") return jsxRuntime;
    if (id === "next/link") {
      return {
        __esModule: true,
        default: function LinkMock(props: Record<string, unknown>) {
          return React.createElement("a", props);
        },
      };
    }
    if (id === "next/navigation") {
      return {
        usePathname: () => options.pathname,
        useRouter: () => ({
          replace: (url: string, opts?: unknown) => replaceCalls.push({ url, opts }),
          push: (url: string) => pushCalls.push(url),
          refresh: () => {},
        }),
        useSearchParams: () => new URLSearchParams(currentSearch),
      };
    }
    if (id === "@tanstack/react-query") {
      return {
        useQueryClient: () => ({}),
        useQuery: () => ({
          data: undefined,
          isLoading: false,
          isFetching: false,
          isError: false,
          refetch: async () => {},
        }),
        useInfiniteQuery: () => ({
          data: undefined,
          hasNextPage: true,
          isFetchingNextPage: false,
          isError: false,
          fetchNextPage: async () => {
            fetchNextPageCalls += 1;
          },
          refetch: async () => {},
        }),
      };
    }
    if (id === "@/libs/swal") {
      return {
        escapeHtml: (s: string) => s,
        showConfirmDialog: async () => ({ isConfirmed: true }),
        showErrorAlert: async () => {},
        showSuccessAlert: async () => {},
        showWarningAlert: async () => {},
        SwalVietSage: { fire: async () => ({ isConfirmed: false }) },
        SWAL_DANGER_BTN_CLASS: "danger",
      };
    }
    if (id === "@/core/http/internal-api-client") {
      return { requestInternalApiEnvelope: async () => ({}) };
    }
    if (id === "@/features/hotel-ops/components/booking-source-badge") {
      return { BookingSourceBadge: () => null };
    }
    if (id === "@/features/billing/resources/group-folios-resource") {
      return { groupFoliosResource: { bind: () => ({ queries: { list: { options: () => ({}) } } }) } };
    }
    if (id === "@/features/billing/resources/folio-preview-resource") {
      return { folioPreviewResource: { bind: () => ({ queries: { detail: { options: () => ({}) } } }) } };
    }
    if (id === "@/features/billing/resources/folio-list-resource") {
      return { folioListResource: { bind: () => ({ infiniteQueries: { list: { options: () => ({}) } } }) } };
    }
    if (id === "@/features/billing/types/billing-contract") {
      return { FOLIO_STATUSES: ["OPEN", "CHECKOUT_PENDING", "CLOSED", "VOID"] };
    }
    if (id === "@/features/billing/utils/money") {
      return { formatMoney: (v: unknown) => String(v ?? 0) };
    }
    if (id === "@/features/billing/components/payment-method-split-input") {
      return { PaymentMethodSplitInput: () => null };
    }
    if (id === "@/features/billing/utils/payment-split") {
      return {
        allocateGroupPaymentForInvoice: () => [],
        createPaymentSplitState: () => ({ mode: "SINGLE", method: "CASH", splits: [] }),
        resolvePaymentSplit: () => ({ ok: true, method: "CASH", summaryLabel: "Tiền mặt" }),
      };
    }
    if (id === "@/app/(vietsage)/_components/vs-icon") {
      return { VsIcon: () => null };
    }
    if (id === "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries") {
      return { invalidateHotelRealtimeQueries: async () => {} };
    }
    if (id === "@/features/hotel-ops/utils/hotel-ops-tab-sync") {
      return { publishHotelRoomChange: () => {} };
    }
    if (id === "@/features/hotel-ops/repositories/staff-rooms-repository") {
      return { staffRoomsRepository: { updateStatus: async () => {} } };
    }
    if (id === "@/features/hotel-ops/resources/staff-rooms-resource") {
      return { staffRoomsResource: { bind: () => ({ queries: { list: { options: () => ({}) } } }) } };
    }
    if (id === "@/features/hotel-ops/utils/check-in-error") {
      return { formatFriendlyHotelOpsError: (error: unknown) => String(error) };
    }
    throw new Error(`Unexpected import in test: ${id}`);
  };

  class MockFormData {
    private form: Record<string, { value?: string }>;
    constructor(form: Record<string, { value?: string }>) {
      this.form = form;
    }
    get(name: string) {
      return this.form[name]?.value ?? "";
    }
  }

  runInNewContext(compiled.outputText, {
    exports: mod.exports,
    module: mod,
    require: fakeRequire,
    URLSearchParams,
    FormData: MockFormData,
    setTimeout,
    clearTimeout,
  });

  const Component = mod.exports.StaffBillingWorkspaceClient as (props: Record<string, unknown>) => React.ReactElement;

  function render(foliosPage: Record<string, unknown>) {
    stateCursor = 0;
    return Component({
      hotelId: "hotel-1",
      foliosPage,
      targetFolio: null,
      canManage: true,
      workspacePath: options.workspacePath,
      invoiceBasePath: options.invoiceBasePath,
    });
  }

  return { render, replaceCalls, pushCalls, getStateSlots: () => stateSlots, getFetchNextPageCalls: () => fetchNextPageCalls };
}

const sampleFolios = [
  {
    id: "folio-open-1",
    folioNumber: "FOL-001",
    status: "OPEN",
    total: 500000,
    currency: "VND",
    room: { id: "r-101", roomNumber: "101" },
    stay: { id: "s-101", guestNameSnapshot: "Nguyen Van A" },
  },
  {
    id: "folio-pending-2",
    folioNumber: "FOL-002",
    status: "CHECKOUT_PENDING",
    total: 800000,
    currency: "VND",
    room: { id: "r-102", roomNumber: "102" },
    stay: { id: "s-102", guestNameSnapshot: "Tran Thi B" },
  },
  {
    id: "folio-closed-3",
    folioNumber: "FOL-003",
    status: "CLOSED",
    invoiceId: "inv-3",
    total: 900000,
    currency: "VND",
    room: { id: "r-103", roomNumber: "103" },
    stay: { id: "s-103", guestNameSnapshot: "Le Van C" },
  },
];

test("Owner checkout filters, scroll loading, cashbook, and invoice actions preserve owner routes", async () => {
  const harness = createWorkspaceHarness({
    pathname: "/owner/hotels/hotel-1/checkout",
    searchParamsString: "folioStatus=OPEN&folioPage=2",
    workspacePath: "/owner/hotels/hotel-1/checkout",
    invoiceBasePath: "/owner/hotels/hotel-1/billing/invoices",
  });

  const tree = harness.render({
    items: sampleFolios,
    total: 60,
    page: 2,
    limit: 25,
  });

  const filterButtons = findNodes(
    tree,
    (el) =>
      el.type === "button" &&
      ["Tất cả", "Chờ trả phòng", "Đang mở"].includes(getText(el).trim()),
  );
  assert.equal(filterButtons.length, 3);

  const pendingBtn = filterButtons.find((el) => getText(el).trim() === "Chờ trả phòng");
  const openBtn = filterButtons.find((el) => getText(el).trim() === "Đang mở");
  const allBtn = filterButtons.find((el) => getText(el).trim() === "Tất cả");
  assert.ok(pendingBtn && openBtn && allBtn);

  (pendingBtn.props.onClick as () => void)();
  (openBtn.props.onClick as () => void)();
  (allBtn.props.onClick as () => void)();

  assert.deepEqual(
    harness.replaceCalls.map((c) => c.url),
    [
      "/owner/hotels/hotel-1/checkout?folioStatus=CHECKOUT_PENDING",
      "/owner/hotels/hotel-1/checkout?folioStatus=OPEN",
      "/owner/hotels/hotel-1/checkout",
    ],
  );

  const listViewport = findNodes(
    tree,
    (el) => typeof el.props.onScroll === "function" && el.props["aria-busy"] === false,
  )[0];
  assert.ok(listViewport);
  (listViewport.props.onScroll as (event: unknown) => void)({
    currentTarget: { scrollHeight: 1000, scrollTop: 850, clientHeight: 100 },
  });
  assert.equal(harness.getFetchNextPageCalls(), 1);

  // Search is realtime without a separate "Tìm" submit button
  const submitSearchButtons = findNodes(
    tree,
    (el) => el.type === "button" && getText(el).trim() === "Tìm",
  );
  assert.equal(submitSearchButtons.length, 0);

  const searchInput = findNodes(
    tree,
    (el) => el.type === "input" && el.props["aria-label"] === "Tìm hóa đơn lưu trú",
  )[0];
  assert.ok(searchInput);
  (searchInput.props.onChange as (event: { target: { value: string } }) => void)({
    target: { value: "102" },
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    harness.replaceCalls.at(-1)?.url,
    "/owner/hotels/hotel-1/checkout?folioStatus=OPEN&folioQuery=102",
  );

  // Re-render and submit / clear preserves /owner/hotels/hotel-1/checkout
  const nextTree = harness.render({
    items: sampleFolios,
    total: 60,
    page: 2,
    limit: 25,
  });
  const form = findNodes(nextTree, (el) => el.type === "form")[0];
  assert.ok(form);
  (form.props.onSubmit as (event: unknown) => void)({
    preventDefault() {},
  });
  assert.equal(
    harness.replaceCalls.at(-1)?.url,
    "/owner/hotels/hotel-1/checkout?folioStatus=OPEN&folioQuery=102",
  );

  // Cashbook shortcut is removed
  const cashbookLinks = findNodes(
    tree,
    (el) =>
      typeof el.props.href === "string" &&
      el.props.href.includes("tab=cashbook"),
  );
  assert.equal(cashbookLinks.length, 0);

  // Selecting closed folio and clicking invoice detail pushes /owner/hotels/hotel-1/billing/invoices/inv-3
  const closedQueueBtn = findNodes(
    tree,
    (el) => el.type === "button" && getText(el).includes("Phòng 103"),
  )[0];
  assert.ok(closedQueueBtn);
  (closedQueueBtn.props.onClick as () => void)();
  const treeAfterSelect = harness.render({
    items: sampleFolios,
    total: 60,
    page: 2,
    limit: 25,
  });
  const viewInvoiceBtn = findNodes(
    treeAfterSelect,
    (el) => el.type === "button" && getText(el).includes("Xuất hóa đơn"),
  )[0];
  assert.ok(viewInvoiceBtn);
  await (viewInvoiceBtn.props.onClick as () => Promise<void>)();
  assert.deepEqual(harness.pushCalls, ["/owner/hotels/hotel-1/billing/invoices/inv-3"]);
});

test("Filtering out the active folio updates selection to the first matching filtered folio", () => {
  const harness = createWorkspaceHarness({
    pathname: "/owner/hotels/hotel-1/checkout",
  });

  // Initial render picks folio-open-1
  harness.render({
    items: sampleFolios,
    total: 3,
    page: 1,
    limit: 25,
  });

  // Filtered render returns only folio-pending-2
  harness.render({
    items: [sampleFolios[1]],
    total: 1,
    page: 1,
    limit: 25,
  });

  // Subsequent render reflects the reconciled selection on folio-pending-2
  const updatedTree = harness.render({
    items: [sampleFolios[1]],
    total: 1,
    page: 1,
    limit: 25,
  });
  const headerHeading = findNodes(
    updatedTree,
    (el) => el.type === "h2" && getText(el).includes("Phòng 102"),
  );
  assert.equal(headerHeading.length, 1);
});

test("Staff billing route keeps staff /hotels/.../billing paths intact", async () => {
  const harness = createWorkspaceHarness({
    pathname: "/hotels/hotel-1/billing",
    workspacePath: "/hotels/hotel-1/billing",
    invoiceBasePath: "/hotels/hotel-1/billing/invoices",
  });

  const tree = harness.render({
    items: sampleFolios,
    total: 3,
    page: 1,
    limit: 25,
  });

  const pendingBtn = findNodes(
    tree,
    (el) => el.type === "button" && getText(el).trim() === "Chờ trả phòng",
  )[0];
  assert.ok(pendingBtn);
  (pendingBtn.props.onClick as () => void)();
  assert.equal(
    harness.replaceCalls[0]?.url,
    "/hotels/hotel-1/billing?folioStatus=CHECKOUT_PENDING",
  );

  const cashbookLink = findNodes(
    tree,
    (el) => typeof el.props.href === "string" && el.props.href.includes("tab=cashbook"),
  )[0];
  assert.equal(cashbookLink, undefined);
});
