import { useMutation, useQuery } from "@tanstack/react-query";
import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import { directBookingRepository } from "../repositories/direct-booking-repository";
import type {
  CancelDirectBookingRequest,
  CreateDirectBookingRequest,
  LookupDirectBookingRequest,
  LookupDirectBookingResponse,
  PublicBookingView,
  PublicCancelResponse,
  PublicHotelDetailResponse,
  PublicHotelsListResponse,
  PublicHotelsQuery,
  PublicQuoteRequest,
  PublicQuoteResponse,
} from "../types/direct-booking-contract";

type PublicScope = Record<string, never>;

type HotelDetailInput = {
  slug: string;
  checkInDate?: string;
  checkOutDate?: string;
  guests?: number;
};

export const directBookingResource = createResource<PublicScope>()({
  namespace: ["vietsage-booking"],
  name: "public-direct-booking",
  scopeKey: () => ["public"],
  queries: {
    hotels: defineQuery<PublicScope, PublicHotelsQuery | undefined, PublicHotelsListResponse>({
      inputKey: (q) => [
        q?.city ?? "",
        q?.keyword ?? "",
        q?.minPrice ?? "",
        q?.maxPrice ?? "",
        q?.starRating ?? "",
        q?.guests ?? "",
        q?.sortBy ?? "rating_desc",
        q?.page ?? 1,
        q?.limit ?? 12,
      ],
      queryFn: ({ input, signal }: ResourceQueryContext<PublicScope, PublicHotelsQuery | undefined>) =>
        directBookingRepository.listHotels(input, signal),
    }),
    hotelDetail: defineQuery<PublicScope, HotelDetailInput, PublicHotelDetailResponse>({
      inputKey: (input) => [
        input.slug,
        input.checkInDate ?? "",
        input.checkOutDate ?? "",
        input.guests ?? "",
      ],
      queryFn: ({ input, signal }: ResourceQueryContext<PublicScope, HotelDetailInput>) =>
        directBookingRepository.getHotelDetail(
          input.slug,
          {
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            guests: input.guests,
          },
          signal,
        ),
    }),
    quote: defineQuery<PublicScope, PublicQuoteRequest, PublicQuoteResponse>({
      inputKey: (input) => [
        input.slug,
        input.items && input.items.length > 0
          ? input.items
              .map((item) => `${item.roomTypeId}:${item.roomsCount}`)
              .sort()
              .join(",")
          : `${input.roomTypeId ?? ""}:${input.roomsCount ?? 1}`,
        input.checkInDate,
        input.checkOutDate,
        input.depositPercent ?? "",
      ],
      queryFn: ({ input, signal }: ResourceQueryContext<PublicScope, PublicQuoteRequest>) =>
        directBookingRepository.quoteStay(input, signal),
    }),
  },
  mutations: {
    createReservation: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<PublicScope, CreateDirectBookingRequest>): Promise<PublicBookingView> =>
        directBookingRepository.createReservation(variables),
      invalidates: [
        { type: "query", operation: "hotelDetail" },
        { type: "query", operation: "quote" },
      ],
    }),
    lookupBooking: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<PublicScope, LookupDirectBookingRequest>): Promise<LookupDirectBookingResponse> =>
        directBookingRepository.lookupBooking(variables),
    }),
    cancelBooking: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<PublicScope, CancelDirectBookingRequest>): Promise<PublicCancelResponse> =>
        directBookingRepository.cancelBooking(variables),
      invalidates: [
        { type: "query", operation: "hotelDetail" },
        { type: "query", operation: "quote" },
      ],
    }),
  },
});

const boundPublicResource = directBookingResource.bind({});

export function usePublicHotels(
  query?: PublicHotelsQuery,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...boundPublicResource.queries.hotels.options(query),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function usePublicHotelDetail(input: HotelDetailInput) {
  return useQuery({
    ...boundPublicResource.queries.hotelDetail.options(input),
    enabled: Boolean(input.slug),
    placeholderData: (previousData) => previousData,
  });
}

export function usePublicQuote(input: PublicQuoteRequest | null) {
  const safeInput: PublicQuoteRequest = input ?? {
    slug: "",
    items: [],
    checkInDate: "",
    checkOutDate: "",
  };
  const hasSelection = Boolean(
    input &&
      ((input.items && input.items.length > 0) ||
        (input.roomTypeId && (input.roomsCount ?? 1) > 0)),
  );
  return useQuery({
    ...boundPublicResource.queries.quote.options(safeInput),
    enabled: Boolean(
      input &&
        input.slug &&
        hasSelection &&
        input.checkInDate &&
        input.checkOutDate &&
        input.checkOutDate > input.checkInDate,
    ),
    retry: false,
  });
}

export function useCreateDirectBooking() {
  return useMutation(boundPublicResource.mutations.createReservation.options());
}

export function useLookupDirectBooking() {
  return useMutation(boundPublicResource.mutations.lookupBooking.options());
}

export function useCancelDirectBooking() {
  return useMutation(boundPublicResource.mutations.cancelBooking.options());
}
