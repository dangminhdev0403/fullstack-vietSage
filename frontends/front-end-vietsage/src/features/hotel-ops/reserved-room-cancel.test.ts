import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const helperSource = readFileSync(
  new URL("./utils/cancel-reservation-action.ts", import.meta.url),
  "utf8",
);
const roomPanelSource = readFileSync(
  new URL("./components/front-desk-room-detail-panel.tsx", import.meta.url),
  "utf8",
);
const editModalSource = readFileSync(
  new URL("./components/edit-reservation-modal.tsx", import.meta.url),
  "utf8",
);
const tapeChartSource = readFileSync(
  new URL("./components/tape-chart/tape-chart-view.tsx", import.meta.url),
  "utf8",
);
const staffRoomsClientSource = readFileSync(
  new URL("../../app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx", import.meta.url),
  "utf8",
);
const staffRoomsPageSource = readFileSync(
  new URL("../../app/(vietsage)/hotels/[hotelId]/rooms/page.tsx", import.meta.url),
  "utf8",
);

type TestNode = { type: unknown; props: Record<string, unknown> };

function transpileAndLoad(
  sourceText: string,
  requireMock: (id: string) => unknown,
): Record<string, unknown> {
  const { outputText, diagnostics } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  });
  assert.equal(diagnostics?.length, 0, "module must transpile without syntax errors");
  const mod = { exports: {} as Record<string, unknown> };
  const run = vm.runInNewContext(
    `(function(require, module, exports) { ${outputText}\n })`,
    { Intl, Date, Number, Boolean, String, Math, Object, Array, Promise, Error, Set, Map },
  );
  run(requireMock, mod, mod.exports);
  return mod.exports;
}

function collectNodes(value: unknown): TestNode[] {
  if (Array.isArray(value)) return value.flatMap(collectNodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const el = value as TestNode;
  return [el, ...collectNodes(el.props.children)];
}

function nodeText(value: unknown): string {
  if (Array.isArray(value)) return value.map(nodeText).join("");
  if (typeof value === "string" || typeof value === "number") return String(value);
  return value && typeof value === "object" && "props" in value
    ? nodeText((value as TestNode).props.children)
    : "";
}

function createReactMock() {
  const states: unknown[] = [];
  let cursor = 0;
  const react = {
    Fragment: "Fragment",
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: { ...(props ?? {}), children },
    }),
    useId: () => "test-id",
    useRef: (initial: unknown) => ({ current: initial }),
    useEffect: () => {},
    useMemo: <T,>(fn: () => T) => fn(),
    useCallback: <T,>(fn: T) => fn,
    useState: <T,>(initial: T | (() => T)) => {
      const idx = cursor++;
      if (!(idx in states)) {
        states[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
      }
      return [
        states[idx],
        (next: T | ((prev: T) => T)) => {
          states[idx] = typeof next === "function" ? (next as (prev: T) => T)(states[idx] as T) : next;
        },
      ];
    },
  };
  return {
    react,
    resetCursor: () => {
      cursor = 0;
    },
  };
}

function runCancelHelper(options: {
  reasonSelect?: string;
  reasonDetails?: string;
  confirmed?: boolean;
  payments?: Array<{ amount?: number; receivedAmount?: number }>;
  paymentQueryFails?: boolean;
  mutationFails?: boolean;
  depositPaidAmount?: number | null;
}) {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const dialogs: Array<Record<string, unknown>> = [];
  const validationErrors: string[] = [];
  const successAlerts: unknown[][] = [];
  const errorAlerts: unknown[][] = [];
  let invalidated = 0;
  let afterCancelCount = 0;

  const swal = {
    SwalVietSage: {
      async fire(config: Record<string, unknown>) {
        dialogs.push(config);
        const value = options.confirmed
          ? (config.preConfirm as () => unknown)()
          : undefined;
        return {
          isConfirmed: Boolean(options.confirmed && value !== false),
          value,
        };
      },
      getPopup: () => ({
        querySelector: (selector: string) => {
          if (selector === "[data-cancel-reason-select]") {
            return { value: options.reasonSelect ?? "GUEST_CANCELLED" };
          }
          if (selector === "[data-cancel-reason-detail]") {
            return { value: options.reasonDetails ?? "" };
          }
          return null;
        },
      }),
      showValidationMessage: (msg: string) => validationErrors.push(msg),
    },
    escapeHtml: (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
    showSuccessAlert: async (...args: unknown[]) => {
      successAlerts.push(args);
    },
    showErrorAlert: async (...args: unknown[]) => {
      errorAlerts.push(args);
    },
    SWAL_DANGER_BTN_CLASS: "danger-btn",
    SWAL_CANCEL_BTN_CLASS: "cancel-btn",
  };

  const mod = transpileAndLoad(helperSource, (id: string) => {
    if (id.endsWith("/swal")) return swal;
    if (id.endsWith("/staff-rooms-repository")) {
      return {
        staffRoomsRepository: {
          listBookingPayments: async () => {
            if (options.paymentQueryFails) throw new Error("payments unavailable");
            return { items: options.payments ?? [{ amount: 500000, receivedAmount: 450000 }] };
          },
          cancelReservation: async (...args: unknown[]) => {
            if (options.mutationFails) throw new Error("cancel failed");
            calls.push({ op: "cancel", args });
            return { id: "res-1", status: "CANCELLED" };
          },
          markNoShowReservation: async (...args: unknown[]) => {
            if (options.mutationFails) throw new Error("noshow failed");
            calls.push({ op: "no-show", args });
            return { id: "res-1", status: "NO_SHOW" };
          },
        },
      };
    }
    if (id.endsWith("/check-in-error")) {
      return { formatFriendlyHotelOpsError: (err: Error) => err.message };
    }
    if (id.endsWith("/invalidate-hotel-realtime-queries")) {
      return {
        invalidateHotelRealtimeQueries: async () => {
          invalidated++;
        },
      };
    }
    return {};
  });

  const promptAndCancelReservation = mod.promptAndCancelReservation as (
    input: Record<string, unknown>,
  ) => Promise<boolean>;

  return {
    execute: () =>
      promptAndCancelReservation({
        hotelId: "hotel-1",
        reservationId: "res-1",
        guestName: "Nguyễn <An>",
        reservationCode: "RES001",
        roomNumber: "102",
        depositPaidAmount: options.depositPaidAmount,
        queryClient: {},
        onAfterCancel: async () => {
          afterCancelCount++;
        },
      }),
    calls,
    dialogs,
    validationErrors,
    successAlerts,
    errorAlerts,
    get invalidated() {
      return invalidated;
    },
    get afterCancelCount() {
      return afterCancelCount;
    },
  };
}

test("promptAndCancelReservation cancels GUEST_CANCELLED with escaped HTML, deposit info, and invalidation", async () => {
  const runner = runCancelHelper({
    confirmed: true,
    reasonSelect: "GUEST_CANCELLED",
    reasonDetails: "  Đổi lịch bay  ",
  });
  const ok = await runner.execute();
  assert.equal(ok, true);
  assert.equal(runner.dialogs[0].reverseButtons, false);
  assert.match(String(runner.dialogs[0].html), /Nguyễn &lt;An&gt;/);
  assert.match(String(runner.dialogs[0].html), /P\.102/);
  assert.match(String(runner.dialogs[0].html), /450\.000/);
  assert.deepEqual(JSON.parse(JSON.stringify(runner.calls)), [
    {
      op: "cancel",
      args: ["hotel-1", "res-1", { reason: "Khách báo hủy: Đổi lịch bay" }],
    },
  ]);
  assert.equal(runner.invalidated, 1);
  assert.equal(runner.afterCancelCount, 1);
  assert.equal(runner.successAlerts.length, 1);
  assert.equal(runner.errorAlerts.length, 0);
});

test("promptAndCancelReservation routes NO_SHOW and handles dismissed or invalid reason safely", async () => {
  const noShowRunner = runCancelHelper({
    confirmed: true,
    reasonSelect: "NO_SHOW",
    paymentQueryFails: true,
  });
  assert.equal(await noShowRunner.execute(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(noShowRunner.calls)), [
    {
      op: "no-show",
      args: ["hotel-1", "res-1", { reason: "Khách không đến" }],
    },
  ]);

  const dismissed = runCancelHelper({ confirmed: false });
  assert.equal(await dismissed.execute(), false);
  assert.equal(dismissed.calls.length, 0);
  assert.equal(dismissed.afterCancelCount, 0);

  const tooLong = runCancelHelper({
    confirmed: true,
    reasonSelect: "GUEST_CANCELLED",
    reasonDetails: "a".repeat(500),
  });
  assert.equal(await tooLong.execute(), false);
  assert.equal(tooLong.validationErrors[0], "Lý do hủy tối đa 500 ký tự.");
  assert.equal(tooLong.calls.length, 0);

  const failed = runCancelHelper({ confirmed: true, mutationFails: true });
  assert.equal(await failed.execute(), false);
  assert.equal(failed.errorAlerts[0][0], "Không thể hủy đặt phòng");
  assert.equal(failed.afterCancelCount, 0);
});

function renderRoomDetailPanel(options: {
  canCancelReservation?: boolean;
  canCheckInStay?: boolean;
  roomStatus?: string;
  reservationStatus?: string;
  activeStay?: Record<string, unknown> | null;
  cancelResult?: boolean;
}) {
  const { react, resetCursor } = createReactMock();
  const cancelPromptCalls: Array<Record<string, unknown>> = [];
  let closed = 0;
  let afterCancelCalled = 0;

  const mod = transpileAndLoad(roomPanelSource, (id: string) => {
    if (id === "react") return { ...react, default: react, __esModule: true };
    if (id === "next/link") return { default: "Link", __esModule: true };
    if (id === "next/navigation") return { usePathname: () => "/hotels/hotel-1/rooms" };
    if (id === "@tanstack/react-query") {
      return {
        useQueryClient: () => ({}),
        useQuery: () => ({ data: undefined, isLoading: false, isError: false, error: null, refetch: async () => {} }),
      };
    }
    if (id.endsWith("/staff-rooms-resource")) {
      const q = { options: () => ({ queryKey: ["test"], queryFn: async () => undefined }) };
      return {
        staffRoomsResource: {
          bind: () => ({
            queries: {
              allRooms: q,
              stayFolio: q,
              bookingPayments: q,
              groupArrivals: q,
            },
          }),
        },
      };
    }
    if (id.endsWith("/room-plan-resource")) {
      return {
        roomPlanResource: {
          bind: () => ({
            queries: {
              plan: { options: () => ({ queryKey: ["plan"], queryFn: async () => undefined }) },
            },
          }),
        },
      };
    }
    if (id.endsWith("/future-room-conflict")) {
      return {
        clampRoomPlanRange: (a: string, b: string) => ({ from: a, to: b }),
        hasRoomPlanConflictForRoom: () => false,
        isNonSellablePhysicalStatus: (s: string) => ["BLOCKED", "MAINTENANCE", "OUT_OF_SERVICE"].includes(s),
        isTimestampOrDateOverlapping: () => false,
        mapRoomStatusConflictLabel: () => "",
        parseHotelDateRange: (a: string, b: string) => ({ inYmd: a.slice(0, 10), outYmd: b.slice(0, 10) }),
      };
    }
    if (id.endsWith("/hotel-ops-display")) {
      return { filterExtraOccupants: () => [] };
    }
    if (id.endsWith("/cancel-reservation-action")) {
      return {
        promptAndCancelReservation: async (input: Record<string, unknown>) => {
          cancelPromptCalls.push(input);
          if (options.cancelResult ?? true) {
            await (input.onAfterCancel as (() => Promise<void>) | undefined)?.();
            return true;
          }
          return false;
        },
      };
    }
    return new Proxy({}, { get: (_t, name) => name });
  });

  const render = () => {
    resetCursor();
    return (mod.FrontDeskRoomDetailPanel as (p: Record<string, unknown>) => TestNode)({
      isOpen: true,
      onClose: () => {
        closed++;
      },
      hotelId: "hotel-1",
      room: {
        id: "room-101",
        roomNumber: "101",
        type: "Deluxe",
        status: options.roomStatus ?? "RESERVED",
        projectedStatus: options.roomStatus ?? "RESERVED",
        activeStay: options.activeStay ?? null,
        projectedReservation: {
          id: "res-101",
          reservationCode: "RES-101",
          guestDisplayName: "Trần Thị B",
          guestPhone: "0901234567",
          status: options.reservationStatus ?? "CONFIRMED",
          plannedCheckInAt: "2026-12-07T14:00:00+07:00",
          plannedCheckOutAt: "2026-12-08T12:00:00+07:00",
        },
      },
      canCheckInStay: options.canCheckInStay ?? true,
      canCancelReservation: options.canCancelReservation ?? false,
      onCheckInReservation: async () => {},
      onCancelReservationComplete: async () => {
        afterCancelCalled++;
      },
    });
  };

  const buttons = (label: string) =>
    collectNodes(render()).filter((n) => n.type === "button" && nodeText(n) === label);

  return {
    buttons,
    cancelPromptCalls,
    get closed() {
      return closed;
    },
    get afterCancelCalled() {
      return afterCancelCalled;
    },
    async clickCancel() {
      const btn = buttons("Hủy đặt phòng")[0];
      assert.ok(btn, "expected Hủy đặt phòng button");
      await (btn.props.onClick as () => unknown)();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test("FrontDeskRoomDetailPanel renders and executes Hủy đặt phòng only for permitted reserved rooms", async () => {
  const permitted = renderRoomDetailPanel({ canCancelReservation: true });
  assert.equal(permitted.buttons("Hủy đặt phòng").length, 1);
  assert.equal(permitted.buttons("Sửa thông tin").length, 1);
  assert.equal(permitted.buttons("Nhận phòng ngay").length, 1);

  await permitted.clickCancel();
  assert.equal(permitted.cancelPromptCalls.length, 1);
  assert.equal(permitted.cancelPromptCalls[0].reservationId, "res-101");
  assert.equal(permitted.cancelPromptCalls[0].roomNumber, "101");
  assert.equal(permitted.afterCancelCalled, 1);
  assert.equal(permitted.closed, 1);

  // Without cancel permission, button must stay hidden
  const readOnly = renderRoomDetailPanel({ canCancelReservation: false });
  assert.equal(readOnly.buttons("Hủy đặt phòng").length, 0);

  // Occupied room or archived reservation must hide cancel button
  const occupied = renderRoomDetailPanel({
    canCancelReservation: true,
    roomStatus: "OCCUPIED",
    activeStay: { id: "stay-1", guestDisplayName: "In House", plannedCheckOutAt: "2026-12-09T12:00:00+07:00" },
  });
  assert.equal(occupied.buttons("Hủy đặt phòng").length, 0);

  for (const archivedStatus of ["CHECKED_IN", "CANCELLED", "NO_SHOW"]) {
    const archived = renderRoomDetailPanel({
      canCancelReservation: true,
      reservationStatus: archivedStatus,
    });
    assert.equal(archived.buttons("Hủy đặt phòng").length, 0);
  }
});

function renderEditModal(options: {
  canCancelReservation?: boolean;
  status?: string;
}) {
  const { react, resetCursor } = createReactMock();
  const cancelCalls: Array<Record<string, unknown>> = [];
  let closed = 0;
  let onCancelledCalls = 0;

  const mod = transpileAndLoad(editModalSource, (id: string) => {
    if (id === "react") return { ...react, default: react, __esModule: true };
    if (id === "@tanstack/react-query") {
      return {
        useQueryClient: () => ({}),
        useQuery: () => ({ data: undefined, isPending: false, isFetching: false, isError: false }),
      };
    }
    if (id.endsWith("/staff-rooms-resource")) {
      const q = { options: () => ({ queryKey: ["test"], queryFn: async () => undefined }) };
      return {
        staffRoomsResource: {
          bind: () => ({
            queries: {
              allRooms: q,
              stayFolio: q,
              bookingPayments: q,
              groupArrivals: q,
            },
          }),
        },
      };
    }
    if (id.endsWith("/room-plan-resource")) {
      return {
        roomPlanResource: {
          bind: () => ({
            queries: {
              plan: { options: () => ({ queryKey: ["plan"], queryFn: async () => undefined }) },
            },
          }),
        },
      };
    }
    if (id.endsWith("/future-room-conflict")) {
      return {
        clampRoomPlanRange: (a: string, b: string) => ({ from: a, to: b }),
        hasRoomPlanConflictForRoom: () => false,
        isNonSellablePhysicalStatus: (s: string) => ["BLOCKED", "MAINTENANCE", "OUT_OF_SERVICE"].includes(s),
        isTimestampOrDateOverlapping: () => false,
        mapRoomStatusConflictLabel: () => "",
        parseHotelDateRange: (a: string, b: string) => ({ inYmd: a.slice(0, 10), outYmd: b.slice(0, 10) }),
      };
    }
    if (id.endsWith("/hotel-ops-display")) {
      return { filterExtraOccupants: () => [] };
    }
    if (id.endsWith("/cancel-reservation-action")) {
      return {
        promptAndCancelReservation: async (input: Record<string, unknown>) => {
          cancelCalls.push(input);
          await (input.onAfterCancel as (() => Promise<void>) | undefined)?.();
          return true;
        },
      };
    }
    if (id.endsWith("/staff-rooms-resource")) {
      const q = { options: () => ({ queryKey: ["test"], queryFn: async () => undefined }) };
      return {
        staffRoomsResource: {
          bind: () => ({
            queries: {
              allRooms: q,
              stayFolio: q,
              bookingPayments: q,
              groupArrivals: q,
            },
          }),
        },
      };
    }
    if (id.endsWith("/room-plan-resource")) {
      return {
        roomPlanResource: {
          bind: () => ({
            queries: {
              plan: { options: () => ({ queryKey: ["plan"], queryFn: async () => undefined }) },
            },
          }),
        },
      };
    }
    if (id.endsWith("/payment-split")) {
      return {
        createPaymentSplitState: () => ({ mode: "SINGLE", method: "CASH" }),
        resolvePaymentSplit: () => ({ ok: true, total: 0, isMixed: false, method: "CASH" }),
      };
    }
    if (id.endsWith("/vietnam-temporal")) {
      return {
        extractVietnamMinuteString: (v: string) => v,
        parseHotelDatetimeToIso: (v: string) => v,
        toVietnamDatetimeLocal: (v: string) => v,
        toVietnamYmd: (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10)),
      };
    }
    if (id.endsWith("/check-in-workspace")) {
      return {
        formatVnDateInput: (v: string) => v,
        toDisplayVnDate: (v: string) => v,
        toIsoDate: (v: string) => v,
      };
    }
    if (id.endsWith("/reservation-room-conflict")) {
      return { resolveReservationRoomConflict: () => null };
    }
    return new Proxy({}, { get: (_t, name) => name });
  });

  const render = () => {
    resetCursor();
    return (mod.EditReservationModal as (p: Record<string, unknown>) => TestNode)({
      isOpen: true,
      onClose: () => {
        closed++;
      },
      hotelId: "hotel-1",
      reservation: {
        id: "res-202",
        reservationCode: "RES-202",
        guestDisplayName: "Lê Văn C",
        roomId: "room-202",
        roomNumber: "202",
        plannedCheckInAt: "2026-12-08T14:00:00+07:00",
        plannedCheckOutAt: "2026-12-09T12:00:00+07:00",
        status: options.status ?? "CONFIRMED",
      },
      canCancelReservation: options.canCancelReservation ?? false,
      onCancelled: async () => {
        onCancelledCalls++;
      },
    });
  };

  const buttons = (label: string) =>
    collectNodes(render()).filter((n) => n.type === "button" && nodeText(n) === label);

  return {
    buttons,
    cancelCalls,
    get closed() {
      return closed;
    },
    get onCancelledCalls() {
      return onCancelledCalls;
    },
    async clickCancel() {
      const btn = buttons("Hủy đặt phòng")[0];
      assert.ok(btn, "expected Hủy đặt phòng button in EditReservationModal");
      await (btn.props.onClick as () => unknown)();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test("EditReservationModal exposes Hủy đặt phòng for cancellable TapeChart/edit flows", async () => {
  const modal = renderEditModal({ canCancelReservation: true, status: "CONFIRMED" });
  assert.equal(modal.buttons("Hủy đặt phòng").length, 1);
  await modal.clickCancel();
  assert.equal(modal.cancelCalls.length, 1);
  assert.equal(modal.cancelCalls[0].reservationId, "res-202");
  assert.equal(modal.onCancelledCalls, 1);
  assert.equal(modal.closed, 1);

  assert.equal(renderEditModal({ canCancelReservation: false }).buttons("Hủy đặt phòng").length, 0);
  for (const status of ["CHECKED_IN", "CHECKED_OUT", "CANCELLED", "NO_SHOW"]) {
    assert.equal(
      renderEditModal({ canCancelReservation: true, status }).buttons("Hủy đặt phòng").length,
      0,
    );
  }
});

test("StaffRoomsClient compact reserved box opens room detail panel and propagates cancel permission", () => {
  assert.match(
    staffRoomsClientSource,
    /if\s*\(stateCategory === "available" && \(isInToday \|\| effectiveStatus === "reserved"\)\)[\s\S]*?openRoomContextPanel\(room,\s*trigger\)/,
  );
  assert.match(staffRoomsClientSource, /canCancelReservation=\{effectiveCanCancelReservation\}/);
  assert.match(staffRoomsPageSource, /canCancelReservation=\{/);
  assert.match(tapeChartSource, /canCancelReservation=\{!isReadOnly && canCancelReservation\}/);
});
