import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";

import {
  staffRoomsRepository,
  type BookingPaymentItem,
  type CollectReceivableInput,
  type CreateBookingPaymentInput,
  type HotelArrivalReservationItem,
  type ListBookingPaymentsQuery,
  type ListReceivablesQuery,
  type ReceivablesPage,
  type StaffRoomsListInput,
  type StayFolioContext,
  type TransferStayToReceivableInput,
} from "@/features/hotel-ops/repositories/staff-rooms-repository";
import type { CashMovementsQuery, CashMovementsResponse } from "@/features/billing/types/billing-contract";
import type {
  BulkReservationInput,
  BulkReservationResult,
  CreateHotelStayInput,
  CreateRoomBlockInput,
  GroupConfirmationData,
  HotelOpsPage,
  HotelCheckInResult,
  HotelRoomBlock,
  HotelRoomSummary,
  HotelConfirmationTemplateConfig,
  HotelPriorityAlertsResponse,
  ReleaseRoomBlockResult,
  ReservationConfirmationData,
  UpdateReservationInput,
  BookingSourcePartnerItem,
  CreateBookingSourcePartnerInput,
  HotelStaffAssignmentItem,
  ListStayDeparturesQuery,
} from "@/features/hotel-ops/types/hotel-ops-contract";

const baseStaffRoomsResource = createResource<{ hotelId: string }>()({
  namespace: ["vietsage"],
  name: "staff-rooms",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    departures: defineQuery({
      inputKey: (input: ListStayDeparturesQuery) => [input.date, input.page, input.limit, input.q ?? "", input.status ?? ""],
      queryFn: ({ scope, input, signal }: ResourceQueryContext<{ hotelId: string }, ListStayDeparturesQuery>) =>
        staffRoomsRepository.listDepartures(scope.hotelId, input, signal),
    }),
    priorityAlerts: defineQuery({
      inputKey: () => ["priority-alerts"],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<{ hotelId: string }, void>): Promise<HotelPriorityAlertsResponse> =>
        staffRoomsRepository.getPriorityAlerts(scope.hotelId, signal),
    }),
    arrivals: defineQuery({
      inputKey: (input: {
        from?: string;
        to?: string;
        includeOverdue?: boolean;
        arrivalStatus?: "assigned" | "unassigned" | "checked_in";
        q?: string;
        limit?: number;
        page?: number;
      }) => [
        input.from ?? "",
        input.to ?? "",
        input.includeOverdue ?? false,
        input.arrivalStatus ?? "",
        input.q ?? "",
        input.limit ?? 100,
        input.page ?? 1,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        {
          from?: string;
          to?: string;
          includeOverdue?: boolean;
          arrivalStatus?: "assigned" | "unassigned" | "checked_in";
          q?: string;
          limit?: number;
          page?: number;
        }
      >) => staffRoomsRepository.listArrivals(scope.hotelId, input, signal),
    }),
    arrivalGroups: defineQuery({
      inputKey: (input: {
        from?: string;
        to?: string;
        groupStatus?: "ready" | "partial" | "completed";
        q?: string;
        limit?: number;
        page?: number;
      }) => [
        input.from ?? "",
        input.to ?? "",
        input.groupStatus ?? "",
        input.q ?? "",
        input.limit ?? 20,
        input.page ?? 1,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        {
          from?: string;
          to?: string;
          groupStatus?: "ready" | "partial" | "completed";
          q?: string;
          limit?: number;
          page?: number;
        }
      >) => staffRoomsRepository.listArrivalGroups(scope.hotelId, input, signal),
    }),
    allRooms: defineQuery({
      inputKey: () => [],
      queryFn: ({ scope, signal }: ResourceQueryContext<{ hotelId: string }, void>) =>
        staffRoomsRepository.listAll(scope.hotelId, signal),
    }),
    list: defineQuery({
      inputKey: (input?: StaffRoomsListInput) => [
        input?.roomTypeId ?? "",
        input?.q ?? "",
        input?.status ?? "",
        input?.type ?? "",
        input?.floor ?? "",
        input?.zone ?? "",
        input?.vipOnly ?? false,
        input?.businessDate ?? "",
        input?.page ?? 1,
        input?.limit ?? 50,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        StaffRoomsListInput | void
      >): Promise<HotelOpsPage<HotelRoomSummary>> =>
        staffRoomsRepository.list(scope.hotelId, input || undefined, signal),
    }),
    stayFolio: defineQuery({
      inputKey: (stayId: string) => [stayId],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        string
      >): Promise<StayFolioContext> =>
        staffRoomsRepository.getStayFolioContext(scope.hotelId, input, signal),
    }),
    groupArrivals: defineQuery({
      inputKey: (groupCode: string) => [groupCode],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        string
      >): Promise<HotelArrivalReservationItem[]> =>
        staffRoomsRepository.listGroupArrivals(scope.hotelId, input, signal),
    }),
    reservationConfirmation: defineQuery({
      inputKey: (input: string | { hotelId?: string; reservationId: string }) => [
        typeof input === "string" ? input : input.reservationId,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        string | { hotelId?: string; reservationId: string }
      >): Promise<ReservationConfirmationData> => {
        const reservationId = typeof input === "string" ? input : input.reservationId;
        const resolvedHotelId =
          typeof input === "object" && input?.hotelId ? input.hotelId : scope.hotelId;
        return staffRoomsRepository.getReservationConfirmation(
          resolvedHotelId,
          reservationId,
          signal,
        );
      },
    }),
    groupConfirmation: defineQuery({
      inputKey: (input: string | { hotelId?: string; groupCode: string }) => [
        typeof input === "string" ? input : input.groupCode,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        string | { hotelId?: string; groupCode: string }
      >): Promise<GroupConfirmationData> => {
        const groupCode = typeof input === "string" ? input : input.groupCode;
        const resolvedHotelId =
          typeof input === "object" && input?.hotelId ? input.hotelId : scope.hotelId;
        return staffRoomsRepository.getGroupConfirmation(
          resolvedHotelId,
          groupCode,
          signal,
        );
      },
    }),
    bookingPayments: defineQuery({
      inputKey: (input?: ListBookingPaymentsQuery) => [
        input?.reservationId ?? "",
        input?.groupCode ?? "",
        input?.stayId ?? "",
        input?.paymentType ?? "",
        input?.page ?? 1,
        input?.limit ?? 50,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        ListBookingPaymentsQuery | void
      >): Promise<HotelOpsPage<BookingPaymentItem>> =>
        staffRoomsRepository.listBookingPayments(scope.hotelId, input || undefined, signal),
    }),
    receivables: defineQuery({
      inputKey: (input?: ListReceivablesQuery) => [
        input?.status ?? "",
        input?.debtorType ?? "",
        input?.q ?? "",
        input?.stayId ?? "",
        input?.reservationId ?? "",
        input?.groupCode ?? "",
        input?.page ?? 1,
        input?.limit ?? 20,
        input?.includeCollections ?? true,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        ListReceivablesQuery | void
      >): Promise<ReceivablesPage> =>
        staffRoomsRepository.listReceivables(scope.hotelId, input || undefined, signal),
    }),
    receivable: defineQuery({
      inputKey: (receivableId: string) => [receivableId],
      queryFn: ({ scope, input, signal }: ResourceQueryContext<{ hotelId: string }, string>) =>
        staffRoomsRepository.getReceivable(scope.hotelId, input, signal),
    }),
    cashMovements: defineQuery({
      inputKey: (input?: CashMovementsQuery) => [
        input?.from ?? "",
        input?.to ?? "",
        input?.paymentMethod ?? "",
        input?.destinationAccount ?? "",
        input?.movementType ?? "",
        input?.q ?? "",
        input?.page ?? 1,
        input?.pageSize ?? 50,
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        CashMovementsQuery | void
      >): Promise<CashMovementsResponse> =>
        staffRoomsRepository.getCashMovements(scope.hotelId, input || undefined, signal),
    }),
    confirmationTemplate: defineQuery({
      inputKey: () => ["default"],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<{ hotelId: string }, void>): Promise<HotelConfirmationTemplateConfig | null> =>
        staffRoomsRepository.getConfirmationTemplate(scope.hotelId, signal),
    }),
    bookingPartners: defineQuery({
      inputKey: (input?: { category?: string; q?: string }) => [
        input?.category ?? "all",
        input?.q ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        { category?: string; q?: string } | void
      >): Promise<BookingSourcePartnerItem[]> =>
        staffRoomsRepository.listBookingPartners(scope.hotelId, input || undefined, signal),
    }),
    staffAssignments: defineQuery({
      inputKey: () => ["all"],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<{ hotelId: string }, void>): Promise<HotelStaffAssignmentItem[]> =>
        staffRoomsRepository.listStaffAssignments(scope.hotelId, signal),
    }),
    roomBlocks: defineQuery({
      inputKey: (input: { roomId: string; from?: string; to?: string }) => [
        input.roomId,
        input.from ?? "",
        input.to ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        { hotelId: string },
        { roomId: string; from?: string; to?: string }
      >): Promise<{ items: HotelRoomBlock[] }> =>
        staffRoomsRepository.listRoomBlocks(
          scope.hotelId,
          input.roomId,
          { from: input.from, to: input.to },
          signal,
        ),
    }),
  },
  mutations: {
    createBookingPartner: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        CreateBookingSourcePartnerInput
      >): Promise<BookingSourcePartnerItem> =>
        staffRoomsRepository.createBookingPartner(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "bookingPartners" }],
    }),
    upsertConfirmationTemplate: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        Partial<HotelConfirmationTemplateConfig>
      >): Promise<HotelConfirmationTemplateConfig> =>
        staffRoomsRepository.upsertConfirmationTemplate(scope.hotelId, variables),
      invalidates: [
        { type: "query", operation: "confirmationTemplate" },
        { type: "query", operation: "reservationConfirmation" },
        { type: "query", operation: "groupConfirmation" },
      ],
    }),
    createBulkReservations: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        BulkReservationInput
      >): Promise<BulkReservationResult> =>
        staffRoomsRepository.createBulkReservations(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    createAndCheckInStay: defineMutation({
      mutationFn: ({ scope, variables }: ResourceMutationContext<{ hotelId: string }, CreateHotelStayInput>): Promise<HotelCheckInResult> =>
        staffRoomsRepository.createAndCheckInStay(scope.hotelId, variables),
    }),
    createBookingPayment: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<{ hotelId: string }, CreateBookingPaymentInput>) =>
        staffRoomsRepository.createBookingPayment(scope.hotelId, variables),
      invalidates: [
        { type: "query", operation: "bookingPayments" },
        { type: "query", operation: "reservationConfirmation" },
        { type: "query", operation: "groupConfirmation" },
      ],
    }),
    transferStayToReceivable: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { stayId: string; payload: TransferStayToReceivableInput }
      >) =>
        staffRoomsRepository.transferStayToReceivable(
          scope.hotelId,
          variables.stayId,
          variables.payload,
        ),
      invalidates: [
        { type: "query", operation: "receivables" },
        { type: "query", operation: "stayFolio" },
      ],
    }),
    collectReceivable: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { receivableId: string; payload: CollectReceivableInput }
      >) =>
        staffRoomsRepository.collectReceivable(
          scope.hotelId,
          variables.receivableId,
          variables.payload,
        ),
      invalidates: [{ type: "query", operation: "receivables" }],
    }),
    checkInReservation: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { reservationId: string; payload?: Record<string, unknown> }
      >) =>
        staffRoomsRepository.checkInReservation(
          scope.hotelId,
          variables.reservationId,
          variables.payload,
        ),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "groupArrivals" },
      ],
    }),
    updateReservation: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { reservationId: string; payload: UpdateReservationInput }
      >) =>
        staffRoomsRepository.updateReservation(
          scope.hotelId,
          variables.reservationId,
          variables.payload,
        ),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "groupArrivals" },
        { type: "query", operation: "reservationConfirmation" },
      ],
    }),
    checkOutStay: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { stayId: string; payload?: { nextRoomStatus?: "PROCESSING" | "MAINTENANCE" } }
      >) =>
        staffRoomsRepository.checkOutStay(
          scope.hotelId,
          variables.stayId,
          variables.payload,
        ),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "groupArrivals" },
      ],
    }),
    createRoomBlock: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { roomId: string; payload: CreateRoomBlockInput }
      >): Promise<HotelRoomBlock> =>
        staffRoomsRepository.createRoomBlock(
          scope.hotelId,
          variables.roomId,
          variables.payload,
        ),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "roomBlocks" },
      ],
    }),
    releaseRoomBlock: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        { hotelId: string },
        { roomId: string; blockId: string }
      >): Promise<ReleaseRoomBlockResult> =>
        staffRoomsRepository.releaseRoomBlock(
          scope.hotelId,
          variables.roomId,
          variables.blockId,
        ),
      invalidates: [
        { type: "query", operation: "list" },
        { type: "query", operation: "roomBlocks" },
      ],
    }),
  },
});

export const staffRoomsResource = Object.assign(baseStaffRoomsResource, {
  queries: {
    list: {
      options: (hotelIdOrInput: string | ({ hotelId: string } & StaffRoomsListInput), input?: StaffRoomsListInput) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource.bind({ hotelId: hotelIdOrInput }).queries.list.options(input);
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.list.options(rest);
      },
    },
    stayFolio: {
      options: (hotelIdOrInput: string | { hotelId: string; stayId: string }, stayId?: string) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource.bind({ hotelId: hotelIdOrInput }).queries.stayFolio.options(stayId ?? "");
        }
        return baseStaffRoomsResource
          .bind({ hotelId: hotelIdOrInput.hotelId })
          .queries.stayFolio.options(hotelIdOrInput.stayId);
      },
    },
    groupArrivals: {
      options: (hotelIdOrInput: string | { hotelId: string; groupCode: string }, groupCode?: string) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource.bind({ hotelId: hotelIdOrInput }).queries.groupArrivals.options(groupCode ?? "");
        }
        return baseStaffRoomsResource
          .bind({ hotelId: hotelIdOrInput.hotelId })
          .queries.groupArrivals.options(hotelIdOrInput.groupCode);
      },
    },
    reservationConfirmation: {
      options: (
        hotelIdOrInput: string | { hotelId: string; reservationId: string },
        reservationId?: string,
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.reservationConfirmation.options(reservationId ?? "");
        }
        return baseStaffRoomsResource
          .bind({ hotelId: hotelIdOrInput.hotelId })
          .queries.reservationConfirmation.options(hotelIdOrInput.reservationId);
      },
    },
    groupConfirmation: {
      options: (
        hotelIdOrInput: string | { hotelId: string; groupCode: string },
        groupCode?: string,
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.groupConfirmation.options(groupCode ?? "");
        }
        return baseStaffRoomsResource
          .bind({ hotelId: hotelIdOrInput.hotelId })
          .queries.groupConfirmation.options(hotelIdOrInput.groupCode);
      },
    },
    bookingPayments: {
      options: (
        hotelIdOrInput: string | ({ hotelId: string } & ListBookingPaymentsQuery),
        query?: ListBookingPaymentsQuery,
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.bookingPayments.options(query);
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.bookingPayments.options(rest);
      },
    },
    receivables: {
      options: (
        hotelIdOrInput: string | ({ hotelId: string } & ListReceivablesQuery),
        query?: ListReceivablesQuery,
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.receivables.options(query);
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.receivables.options(rest);
      },
    },
    cashMovements: {
      options: (
        hotelIdOrInput: string | ({ hotelId: string } & CashMovementsQuery),
        query?: CashMovementsQuery,
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.cashMovements.options(query);
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.cashMovements.options(rest);
      },
    },
    confirmationTemplate: {
      options: (hotelIdOrInput: string | { hotelId: string }) => {
        const hotelId = typeof hotelIdOrInput === "string" ? hotelIdOrInput : hotelIdOrInput.hotelId;
        return baseStaffRoomsResource.bind({ hotelId }).queries.confirmationTemplate.options(undefined);
      },
    },
    bookingPartners: {
      options: (
        hotelIdOrInput: string | ({ hotelId: string } & { category?: string; q?: string }),
        query?: { category?: string; q?: string },
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.bookingPartners.options(query);
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.bookingPartners.options(rest);
      },
    },
    staffAssignments: {
      options: (hotelIdOrInput: string | { hotelId: string }) => {
        const hotelId = typeof hotelIdOrInput === "string" ? hotelIdOrInput : hotelIdOrInput.hotelId;
        return baseStaffRoomsResource.bind({ hotelId }).queries.staffAssignments.options(undefined);
      },
    },
    roomBlocks: {
      options: (
        hotelIdOrInput:
          | string
          | { hotelId: string; roomId: string; from?: string; to?: string },
        input?: { roomId: string; from?: string; to?: string },
      ) => {
        if (typeof hotelIdOrInput === "string") {
          return baseStaffRoomsResource
            .bind({ hotelId: hotelIdOrInput })
            .queries.roomBlocks.options(input ?? { roomId: "" });
        }
        const { hotelId, ...rest } = hotelIdOrInput;
        return baseStaffRoomsResource.bind({ hotelId }).queries.roomBlocks.options(rest);
      },
    },
  },
});
