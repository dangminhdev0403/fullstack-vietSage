import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import { cameraRepository } from "../repositories/camera-repository";
import type {
  AssignCameraRoomsPayload,
  CameraEventsQuery,
} from "../types/camera-contract";

type Scope = { hotelId: string };

export const cameraResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "camera-integration",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    summary: defineQuery({
      inputKey: (query: CameraEventsQuery) => [
        "summary",
        query.from ?? "",
        query.to ?? "",
        query.roomId ?? "",
        query.occupancyAtEvent ?? "",
        query.eventOccupancy ?? "",
        query.vacantEntryOnly ?? false,
        query.q ?? "",
        query.page ?? 1,
        query.limit ?? 50,
      ],
      queryFn: ({ scope, input, signal }: ResourceQueryContext<Scope, CameraEventsQuery>) =>
        cameraRepository.getEventsSummary(scope.hotelId, input, signal),
    }),
    cameras: defineQuery({
      inputKey: () => ["cameras"],
      queryFn: ({ scope, signal }: ResourceQueryContext<Scope, void>) =>
        cameraRepository.listCameras(scope.hotelId, signal),
    }),
    rooms: defineQuery({
      inputKey: () => ["rooms"],
      queryFn: ({ scope, signal }: ResourceQueryContext<Scope, void>) =>
        cameraRepository.listRoomsForMapping(scope.hotelId, signal),
    }),
    telegramRoute: defineQuery({
      inputKey: () => ["telegram-route"],
      queryFn: ({ scope, signal }: ResourceQueryContext<Scope, void>) =>
        cameraRepository.getTelegramRoute(scope.hotelId, signal),
    }),
  },
  mutations: {
    assignRooms: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, AssignCameraRoomsPayload>) =>
        cameraRepository.assignRooms(scope.hotelId, variables),
    }),
    createPhotoTicket: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, { eventId: string }>) =>
        cameraRepository.createPhotoTicket(scope.hotelId, variables.eventId),
    }),
    saveTelegramRoute: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, { telegramChatId: string; isActive: boolean }>) =>
        cameraRepository.saveTelegramRoute(scope.hotelId, variables),
    }),
    testTelegramRoute: defineMutation({
      mutationFn: ({ scope }: ResourceMutationContext<Scope, void>) =>
        cameraRepository.testTelegramRoute(scope.hotelId),
    }),
  },
});
