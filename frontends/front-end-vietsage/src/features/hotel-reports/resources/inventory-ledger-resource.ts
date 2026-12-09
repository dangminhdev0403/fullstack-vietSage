import {
  createResource,
  defineMutation,
  defineQuery,
  type ResourceMutationContext,
  type ResourceQueryContext,
} from "@dangminhdev04032005/query-resource";
import { inventoryLedgerRepository } from "../repositories/inventory-ledger-repository";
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

type Scope = { hotelId: string };

export const inventoryLedgerResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "hotel-inventory-ledger",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    getLedger: defineQuery({
      inputKey: (input: InventoryLedgerQuery) => [
        input.from ?? "",
        input.to ?? "",
        input.itemId ?? "",
        input.type ?? "",
        input.includeInactive ? "1" : "0",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<Scope, InventoryLedgerQuery>) =>
        inventoryLedgerRepository.getLedger(scope.hotelId, input, signal),
    }),
  },
  mutations: {
    createCategory: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, CreateInventoryCategoryInput>) =>
        inventoryLedgerRepository.createCategory(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    updateCategory: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { categoryId: string; body: UpdateInventoryCategoryInput }
      >) =>
        inventoryLedgerRepository.updateCategory(
          scope.hotelId,
          variables.categoryId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    deleteCategory: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, string>) =>
        inventoryLedgerRepository.deleteCategory(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    createItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, CreateInventoryItemInput>) =>
        inventoryLedgerRepository.createItem(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    updateItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { itemId: string; body: UpdateInventoryItemInput }
      >) =>
        inventoryLedgerRepository.updateItem(
          scope.hotelId,
          variables.itemId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    deleteItem: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, string>) =>
        inventoryLedgerRepository.deleteItem(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    createBatchTransactions: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, CreateInventoryBatchInput>) =>
        inventoryLedgerRepository.createBatchTransactions(
          scope.hotelId,
          variables,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    updateTransaction: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { txId: string; body: UpdateInventoryTransactionInput }
      >) =>
        inventoryLedgerRepository.updateTransaction(
          scope.hotelId,
          variables.txId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    voidTransaction: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { txId: string; body: VoidInventoryTransactionInput }
      >) =>
        inventoryLedgerRepository.voidTransaction(
          scope.hotelId,
          variables.txId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    restoreTransaction: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { txId: string; body: RestoreInventoryTransactionInput }
      >) =>
        inventoryLedgerRepository.restoreTransaction(
          scope.hotelId,
          variables.txId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    upsertOpeningBalance: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, UpsertInventoryOpeningBalanceInput>) =>
        inventoryLedgerRepository.upsertOpeningBalance(
          scope.hotelId,
          variables,
        ),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
    downloadImportTemplate: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, string | undefined>) =>
        inventoryLedgerRepository.downloadImportTemplate(
          scope.hotelId,
          variables,
        ),
    }),
    previewExcelImport: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, ExcelImportFileInput>) =>
        inventoryLedgerRepository.previewExcelImport(scope.hotelId, variables),
    }),
    commitExcelImport: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, ExcelImportFileInput>) =>
        inventoryLedgerRepository.commitExcelImport(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "getLedger" }],
    }),
  },
});
