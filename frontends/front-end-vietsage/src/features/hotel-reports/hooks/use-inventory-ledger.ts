"use client";

import { useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { inventoryLedgerResource } from "../resources/inventory-ledger-resource";
import type {
  CreateInventoryBatchInput,
  CreateInventoryCategoryInput,
  CreateInventoryItemInput,
  ExcelImportFileInput,
  InventoryLedgerQuery,
  RestoreInventoryTransactionInput,
  UpdateInventoryCategoryInput,
  UpdateInventoryItemInput,
  UpdateInventoryTransactionInput,
  UpsertInventoryOpeningBalanceInput,
  VoidInventoryTransactionInput,
} from "../types/inventory-ledger-contract";

export function useInventoryLedger(
  hotelId: string,
  input: InventoryLedgerQuery,
) {
  const resource = useMemo(
    () => inventoryLedgerResource.bind({ hotelId }),
    [hotelId],
  );
  const query = useQuery({
    ...resource.queries.getLedger.options(input),
    refetchOnWindowFocus: true,
  });

  const createCategory = useMutation(resource.mutations.createCategory.options());
  const updateCategory = useMutation(resource.mutations.updateCategory.options());
  const deleteCategory = useMutation(resource.mutations.deleteCategory.options());
  const createItem = useMutation(resource.mutations.createItem.options());
  const updateItem = useMutation(resource.mutations.updateItem.options());
  const deleteItem = useMutation(resource.mutations.deleteItem.options());
  const createBatch = useMutation(
    resource.mutations.createBatchTransactions.options(),
  );
  const updateTx = useMutation(resource.mutations.updateTransaction.options());
  const voidTx = useMutation(resource.mutations.voidTransaction.options());
  const restoreTx = useMutation(resource.mutations.restoreTransaction.options());
  const upsertOpening = useMutation(
    resource.mutations.upsertOpeningBalance.options(),
  );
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
      createCategory.isPending ||
      updateCategory.isPending ||
      deleteCategory.isPending ||
      createItem.isPending ||
      updateItem.isPending ||
      deleteItem.isPending ||
      createBatch.isPending ||
      updateTx.isPending ||
      voidTx.isPending ||
      restoreTx.isPending ||
      upsertOpening.isPending ||
      downloadTemplate.isPending ||
      previewExcel.isPending ||
      commitExcel.isPending,
    createCategory: (body: CreateInventoryCategoryInput) =>
      createCategory.mutateAsync(body),
    updateCategory: (categoryId: string, body: UpdateInventoryCategoryInput) =>
      updateCategory.mutateAsync({ categoryId, body }),
    deleteCategory: (categoryId: string) =>
      deleteCategory.mutateAsync(categoryId),
    createItem: (body: CreateInventoryItemInput) => createItem.mutateAsync(body),
    updateItem: (itemId: string, body: UpdateInventoryItemInput) =>
      updateItem.mutateAsync({ itemId, body }),
    deleteItem: (itemId: string) => deleteItem.mutateAsync(itemId),
    createBatchTransactions: (body: CreateInventoryBatchInput) =>
      createBatch.mutateAsync(body),
    updateTransaction: (txId: string, body: UpdateInventoryTransactionInput) =>
      updateTx.mutateAsync({ txId, body }),
    voidTransaction: (txId: string, body: VoidInventoryTransactionInput) =>
      voidTx.mutateAsync({ txId, body }),
    restoreTransaction: (txId: string, body: RestoreInventoryTransactionInput) =>
      restoreTx.mutateAsync({ txId, body }),
    upsertOpeningBalance: (body: UpsertInventoryOpeningBalanceInput) =>
      upsertOpening.mutateAsync(body),
    downloadImportTemplate: (periodMonth?: string) =>
      downloadTemplate.mutateAsync(periodMonth),
    previewExcelImport: (body: ExcelImportFileInput) =>
      previewExcel.mutateAsync(body),
    commitExcelImport: (body: ExcelImportFileInput) =>
      commitExcel.mutateAsync(body),
  };
}
