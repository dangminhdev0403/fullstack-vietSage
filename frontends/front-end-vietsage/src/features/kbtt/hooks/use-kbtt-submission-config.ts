"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { bcaSubmissionResource } from "../resources/bca-submission-resource";
import { kbttResource } from "../resources/kbtt-resource";
import type {
  CreateBcaCccdExceptionPayload,
  ListBcaCccdExceptionsParams,
  ListBcaSubmissionsParams,
  PatchBcaSubmissionConfigPayload,
} from "../types/bca-submission-contract";

export function useKbttSubmissionConfig(hotelId: string, enabled = true) {
  const resource = useMemo(() => bcaSubmissionResource.bind({ hotelId }), [hotelId]);

  const configOptions = useMemo(
    () => ({
      ...resource.queries.submissionConfig.options(undefined),
      enabled: Boolean(hotelId) && enabled,
      retry: false,
    }),
    [resource, hotelId, enabled],
  );
  const statsOptions = useMemo(
    () => ({
      ...resource.queries.submissionStatistics.options(undefined),
      enabled: Boolean(hotelId) && enabled,
      refetchInterval: 30_000,
      retry: false,
    }),
    [resource, hotelId, enabled],
  );
  const updateOptions = useMemo(
    () => resource.mutations.updateSubmissionConfig.options(),
    [resource],
  );

  const config = useQuery(configOptions);
  const statistics = useQuery(statsOptions);
  const updateMutation = useMutation(updateOptions);

  return {
    config,
    statistics,
    saving: updateMutation.isPending,
    updateConfig: (patch: PatchBcaSubmissionConfigPayload) =>
      updateMutation.mutateAsync(patch),
  };
}

export function useKbttSubmissions(
  hotelId: string,
  params: ListBcaSubmissionsParams,
  enabled = true,
) {
  const queryClient = useQueryClient();
  const resource = useMemo(() => bcaSubmissionResource.bind({ hotelId }), [hotelId]);
  const legacyKbtt = useMemo(() => kbttResource.bind({ hotelId }), [hotelId]);

  const listOptions = useMemo(
    () => ({
      ...resource.queries.submissions.options(params),
      enabled: Boolean(hotelId) && enabled,
      retry: false,
    }),
    [resource, hotelId, enabled, params],
  );
  const retryOptions = useMemo(
    () => resource.mutations.retrySubmission.options(),
    [resource],
  );
  const reconcileOptions = useMemo(
    () => resource.mutations.reconcileSubmission.options(),
    [resource],
  );

  const list = useQuery(listOptions);
  const retryMutation = useMutation(retryOptions);
  const reconcileMutation = useMutation(reconcileOptions);

  const syncLegacyDeclarations = () => {
    void legacyKbtt.queries.declarations.invalidateAll(queryClient);
    void legacyKbtt.queries.inHouseDeclarations.invalidateAll(queryClient);
    void legacyKbtt.queries.reconciliationLocal.invalidateAll(queryClient);
  };

  return {
    list,
    retrying: retryMutation.isPending,
    reconciling: reconcileMutation.isPending,
    retry: async (variables: {
      id: string;
      bypassDailyLimit?: boolean;
      confirmReconciledNotOnBca?: boolean;
      reason?: string;
    }) => {
      const res = await retryMutation.mutateAsync(variables);
      syncLegacyDeclarations();
      return res;
    },
    reconcile: async (variables: {
      id: string;
      action: "MARK_SUBMITTED" | "DISMISS";
      note: string;
    }) => {
      const res = await reconcileMutation.mutateAsync(variables);
      syncLegacyDeclarations();
      return res;
    },
  };
}

export function useKbttSubmissionDetail(hotelId: string, id: string | null) {
  const resource = useMemo(() => bcaSubmissionResource.bind({ hotelId }), [hotelId]);
  const detailOptions = useMemo(
    () => ({
      ...resource.queries.submissionDetail.options({ id: id ?? "" }),
      enabled: Boolean(hotelId && id),
      retry: false,
    }),
    [resource, hotelId, id],
  );
  return useQuery(detailOptions);
}

export function useKbttCccdExceptions(
  hotelId: string,
  params: ListBcaCccdExceptionsParams,
  enabled = true,
) {
  const resource = useMemo(() => bcaSubmissionResource.bind({ hotelId }), [hotelId]);
  const listOptions = useMemo(
    () => ({
      ...resource.queries.cccdExceptions.options(params),
      enabled: Boolean(hotelId) && enabled,
      retry: false,
    }),
    [resource, hotelId, enabled, params],
  );
  const createOptions = useMemo(
    () => resource.mutations.createCccdException.options(),
    [resource],
  );
  const approvalOptions = useMemo(
    () => resource.mutations.updateCccdExceptionApproval.options(),
    [resource],
  );
  const revokeOptions = useMemo(
    () => resource.mutations.revokeCccdException.options(),
    [resource],
  );

  const list = useQuery(listOptions);
  const createMutation = useMutation(createOptions);
  const approvalMutation = useMutation(approvalOptions);
  const revokeMutation = useMutation(revokeOptions);

  return {
    list,
    creating: createMutation.isPending,
    updatingApproval: approvalMutation.isPending,
    revoking: revokeMutation.isPending,
    createException: (payload: CreateBcaCccdExceptionPayload) =>
      createMutation.mutateAsync(payload),
    updateApproval: (variables: {
      id: string;
      approvalStatus: "APPROVED" | "REJECTED";
      note?: string;
    }) => approvalMutation.mutateAsync(variables),
    revokeException: (variables: { id: string; reason?: string }) =>
      revokeMutation.mutateAsync(variables),
  };
}
