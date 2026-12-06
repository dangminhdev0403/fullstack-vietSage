import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import { bcaSubmissionRepository } from "../repositories/bca-submission-repository";
import type {
  BcaCccdExceptionItem,
  BcaCccdExceptionsPage,
  BcaReconcileResponse,
  BcaRetryResponse,
  BcaSubmissionConfig,
  BcaSubmissionDetail,
  BcaSubmissionsPage,
  BcaSubmissionStatistics,
  CreateBcaCccdExceptionPayload,
  ListBcaCccdExceptionsParams,
  ListBcaSubmissionsParams,
  PatchBcaSubmissionConfigPayload,
} from "../types/bca-submission-contract";

type HotelScope = { hotelId: string };

const submissionConfigInvalidates = [
  { type: "query", operation: "submissionConfig" },
  { type: "query", operation: "submissionStatistics" },
  { type: "query", operation: "submissions" },
  { type: "query", operation: "submissionDetail" },
] as const;

const cccdExceptionInvalidates = [
  { type: "query", operation: "cccdExceptions" },
  { type: "query", operation: "submissionStatistics" },
] as const;

export const bcaSubmissionResource = createResource<HotelScope>()({
  namespace: ["vietsage"],
  name: "bca-submission",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    submissionConfig: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<HotelScope, void>): Promise<BcaSubmissionConfig> =>
        bcaSubmissionRepository.getSubmissionConfig(scope.hotelId, signal),
    }),
    submissionStatistics: defineQuery({
      inputKey: () => [],
      queryFn: ({
        scope,
        signal,
      }: ResourceQueryContext<HotelScope, void>): Promise<BcaSubmissionStatistics> =>
        bcaSubmissionRepository.getSubmissionStatistics(scope.hotelId, signal),
    }),
    submissions: defineQuery({
      inputKey: (input: ListBcaSubmissionsParams = {}) => [
        input.page ?? 1,
        input.limit ?? 20,
        input.status ?? "",
        input.expiredOnly ? "1" : "0",
        input.q?.trim() ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        HotelScope,
        ListBcaSubmissionsParams | undefined
      >): Promise<BcaSubmissionsPage> =>
        bcaSubmissionRepository.listSubmissions(scope.hotelId, input, signal),
    }),
    submissionDetail: defineQuery({
      inputKey: ({ id }: { id: string }) => [id],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<HotelScope, { id: string }>): Promise<BcaSubmissionDetail> =>
        bcaSubmissionRepository.getSubmissionDetail(scope.hotelId, input.id, signal),
    }),
    cccdExceptions: defineQuery({
      inputKey: (input: ListBcaCccdExceptionsParams = {}) => [
        input.page ?? 1,
        input.limit ?? 20,
        input.approvalStatus ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<
        HotelScope,
        ListBcaCccdExceptionsParams | undefined
      >): Promise<BcaCccdExceptionsPage> =>
        bcaSubmissionRepository.listCccdExceptions(scope.hotelId, input, signal),
    }),
  },
  mutations: {
    updateSubmissionConfig: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelScope,
        PatchBcaSubmissionConfigPayload
      >): Promise<BcaSubmissionConfig> =>
        bcaSubmissionRepository.patchSubmissionConfig(scope.hotelId, variables),
      invalidates: submissionConfigInvalidates,
    }),
    retrySubmission: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelScope,
        {
          id: string;
          bypassDailyLimit?: boolean;
          confirmReconciledNotOnBca?: boolean;
          reason?: string;
        }
      >): Promise<BcaRetryResponse> =>
        bcaSubmissionRepository.retrySubmission(scope.hotelId, variables.id, {
          bypassDailyLimit: variables.bypassDailyLimit,
          confirmReconciledNotOnBca: variables.confirmReconciledNotOnBca,
          reason: variables.reason,
        }),
      invalidates: submissionConfigInvalidates,
    }),
    reconcileSubmission: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelScope,
        { id: string; action: "MARK_SUBMITTED" | "DISMISS"; note: string }
      >): Promise<BcaReconcileResponse> =>
        bcaSubmissionRepository.reconcileSubmission(scope.hotelId, variables.id, {
          action: variables.action,
          note: variables.note,
        }),
      invalidates: submissionConfigInvalidates,
    }),
    createCccdException: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelScope,
        CreateBcaCccdExceptionPayload
      >): Promise<BcaCccdExceptionItem> =>
        bcaSubmissionRepository.createCccdException(scope.hotelId, variables),
      invalidates: cccdExceptionInvalidates,
    }),
    updateCccdExceptionApproval: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        HotelScope,
        { id: string; approvalStatus: "APPROVED" | "REJECTED"; note?: string }
      >): Promise<BcaCccdExceptionItem> =>
        bcaSubmissionRepository.updateCccdExceptionApproval(scope.hotelId, variables.id, {
          approvalStatus: variables.approvalStatus,
          note: variables.note,
        }),
      invalidates: cccdExceptionInvalidates,
    }),
    revokeCccdException: defineMutation({
      defaults: { retry: false, networkMode: "always" },
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<HotelScope, { id: string; reason?: string }>) =>
        bcaSubmissionRepository.revokeCccdException(scope.hotelId, variables.id, {
          reason: variables.reason,
        }),
      invalidates: cccdExceptionInvalidates,
    }),
  },
});
