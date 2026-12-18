"use client";

import { useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { revenueBookResource } from "../resources/revenue-book-resource";
import type { ExcelImportFileInput } from "../types/inventory-ledger-contract";
import type {
  BulkDeferRevenueDebtInput,
  BulkSettleRevenueDebtInput,
  CancelDeferRevenueDebtInput,
  CollectRevenueInput,
  CreateRevenueEntryInput,
  DeferRevenueDebtInput,
  EditRevenueBookCellInput,
  RevenueBookQuery,
  UpdateRevenueEntryInput,
  UpsertRevenueTargetInput,
  VoidRevenueEntryInput,
} from "../types/revenue-book-contract";

export function useRevenueBook(hotelId: string, input: RevenueBookQuery) {
  const resource = useMemo(
    () => revenueBookResource.bind({ hotelId }),
    [hotelId],
  );
  const query = useQuery({
    ...resource.queries.list.options(input),
    refetchOnWindowFocus: true,
  });
  const create = useMutation(resource.mutations.create.options());
  const update = useMutation(resource.mutations.update.options());
  const collect = useMutation(resource.mutations.collect.options());
  const collectReceivable = useMutation(
    resource.mutations.collectReceivable.options(),
  );
  const settleFolio = useMutation(resource.mutations.settleFolio.options());
  const cancel = useMutation(resource.mutations.void.options());
  const note = useMutation(resource.mutations.updateNote.options());
  const editInlineCellMutation = useMutation(
    resource.mutations.editInlineCell.options(),
  );
  const toggleFrontdeskEditMutation = useMutation(
    resource.mutations.toggleFrontdeskEdit.options(),
  );
  const defer = useMutation(resource.mutations.deferDebt.options());
  const cancelDefer = useMutation(resource.mutations.cancelDeferDebt.options());
  const bulkDefer = useMutation(resource.mutations.bulkDeferDebt.options());
  const bulkSettle = useMutation(resource.mutations.bulkSettleDebt.options());
  const downloadTemplate = useMutation(
    resource.mutations.downloadImportTemplate.options(),
  );
  const previewExcel = useMutation(
    resource.mutations.previewExcelImport.options(),
  );
  const commitExcel = useMutation(
    resource.mutations.commitExcelImport.options(),
  );
  return {
    ...query,
    busy:
      create.isPending ||
      update.isPending ||
      collect.isPending ||
      collectReceivable.isPending ||
      settleFolio.isPending ||
      cancel.isPending ||
      note.isPending ||
      editInlineCellMutation.isPending ||
      toggleFrontdeskEditMutation.isPending ||
      defer.isPending ||
      cancelDefer.isPending ||
      bulkDefer.isPending ||
      bulkSettle.isPending ||
      downloadTemplate.isPending ||
      previewExcel.isPending ||
      commitExcel.isPending,
    async createEntry(body: CreateRevenueEntryInput) {
      await create.mutateAsync(body);
    },
    async updateEntry(id: string, body: UpdateRevenueEntryInput) {
      await update.mutateAsync({ id, body });
    },
    async collectEntry(id: string, body: CollectRevenueInput) {
      await collect.mutateAsync({ id, body });
    },
    async collectReceivable(
      receivableId: string,
      body: {
        collectedAmount: number;
        paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
      },
    ) {
      await collectReceivable.mutateAsync({ receivableId, body });
    },
    async settleFolio(
      folioId: string,
      body: {
        amount: number;
        paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
      },
    ) {
      await settleFolio.mutateAsync({ folioId, body });
    },
    async voidEntry(id: string, body: VoidRevenueEntryInput) {
      await cancel.mutateAsync({ id, body });
    },
    async updateNote(
      accountKey: string,
      notes?: string | null,
      roomId?: string | null,
      expectedPriorNote?: string | null,
    ) {
      await note.mutateAsync({ accountKey, notes, roomId, expectedPriorNote });
    },
    async editInlineCell(body: EditRevenueBookCellInput) {
      await editInlineCellMutation.mutateAsync(body);
    },
    async toggleFrontdeskEdit(allowFrontdeskEdit: boolean) {
      await toggleFrontdeskEditMutation.mutateAsync({ allowFrontdeskEdit });
    },
    async deferDebt(body: DeferRevenueDebtInput) {
      await defer.mutateAsync(body);
    },
    async cancelDeferDebt(body: CancelDeferRevenueDebtInput) {
      await cancelDefer.mutateAsync(body);
    },
    bulkDeferDebt(body: BulkDeferRevenueDebtInput) {
      return bulkDefer.mutateAsync(body);
    },
    bulkSettleDebt(body: BulkSettleRevenueDebtInput) {
      return bulkSettle.mutateAsync(body);
    },
    downloadImportTemplate() {
      return downloadTemplate.mutateAsync(undefined);
    },
    previewExcelImport(body: ExcelImportFileInput) {
      return previewExcel.mutateAsync(body);
    },
    commitExcelImport(body: ExcelImportFileInput) {
      return commitExcel.mutateAsync(body);
    },
  };
}

export function useUpsertRevenueTarget(hotelId: string) {
  const resource = useMemo(
    () => revenueBookResource.bind({ hotelId }),
    [hotelId],
  );
  const mutation = useMutation(resource.mutations.upsertTarget.options());
  return {
    ...mutation,
    upsertTarget(input: UpsertRevenueTargetInput) {
      return mutation.mutateAsync(input);
    },
  };
}
