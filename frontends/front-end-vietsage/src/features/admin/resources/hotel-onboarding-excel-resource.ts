import {
  createResource,
  defineMutation,
  type ResourceMutationContext,
} from "@dangminhdev04032005/query-resource";
import { hotelOnboardingExcelRepository } from "../repositories/hotel-onboarding-excel-repository";
import type {
  OnboardingExcelCommitInput,
  OnboardingExcelPreviewInput,
} from "../types/hotel-onboarding-excel-contract";

export type HotelOnboardingExcelScope = Record<string, never>;

export const hotelOnboardingExcelResource = createResource<HotelOnboardingExcelScope>()({
  namespace: ["vietsage"],
  name: "hotel-onboarding-excel",
  scopeKey: () => ["admin", "hotels", "onboarding-excel"],
  queries: {},
  mutations: {
    downloadTemplate: defineMutation({
      mutationFn: () => hotelOnboardingExcelRepository.downloadTemplate(),
    }),
    preview: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<HotelOnboardingExcelScope, OnboardingExcelPreviewInput>) =>
        hotelOnboardingExcelRepository.preview(variables),
    }),
    commit: defineMutation({
      mutationFn: ({
        variables,
      }: ResourceMutationContext<HotelOnboardingExcelScope, OnboardingExcelCommitInput>) =>
        hotelOnboardingExcelRepository.commit(variables),
    }),
  },
});
