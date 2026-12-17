import {
  createResource,
  defineQuery,
  defineMutation,
  type ResourceQueryContext,
  type ResourceMutationContext,
} from "@dangminhdev04032005/query-resource";
import { revenueBookRepository } from "../repositories/revenue-book-repository";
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
  ToggleFrontdeskRevenueEditInput,
  UpdateRevenueEntryInput,
  UpsertRevenueTargetInput,
  VoidRevenueEntryInput,
} from "../types/revenue-book-contract";

type Scope = { hotelId: string };
export const revenueBookResource = createResource<Scope>()({
  namespace: ["vietsage"],
  name: "hotel-revenue-book",
  scopeKey: ({ hotelId }) => ["hotel", hotelId],
  queries: {
    list: defineQuery({
      inputKey: (input: RevenueBookQuery) => [
        input.from ?? "",
        input.to ?? "",
        input.category ?? "",
        input.serviceCategoryId ?? "",
        input.paymentMethod ?? "",
        input.source ?? "",
        input.settlementStatus ?? "",
      ],
      queryFn: ({
        scope,
        input,
        signal,
      }: ResourceQueryContext<Scope, RevenueBookQuery>) =>
        revenueBookRepository.list(scope.hotelId, input, signal),
    }),
  },
  mutations: {
    create: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, CreateRevenueEntryInput>) =>
        revenueBookRepository.create(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    update: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { id: string; body: UpdateRevenueEntryInput }
      >) =>
        revenueBookRepository.update(
          scope.hotelId,
          variables.id,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    collect: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { id: string; body: CollectRevenueInput }
      >) =>
        revenueBookRepository.collect(
          scope.hotelId,
          variables.id,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    collectReceivable: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        {
          receivableId: string;
          body: {
            collectedAmount: number;
            paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
          };
        }
      >) =>
        revenueBookRepository.collectReceivable(
          scope.hotelId,
          variables.receivableId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    settleFolio: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        {
          folioId: string;
          body: {
            amount: number;
            paymentMethod?: "CASH" | "BANK_TRANSFER" | "MANUAL";
          };
        }
      >) =>
        revenueBookRepository.settleFolio(
          scope.hotelId,
          variables.folioId,
          variables.body,
        ),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    void: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        { id: string; body: VoidRevenueEntryInput }
      >) =>
        revenueBookRepository.void(scope.hotelId, variables.id, variables.body),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    updateNote: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<
        Scope,
        {
          accountKey: string;
          notes?: string | null;
          roomId?: string | null;
          expectedPriorNote?: string | null;
        }
      >) =>
        revenueBookRepository.updateNote(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    editInlineCell: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, EditRevenueBookCellInput>) =>
        revenueBookRepository.editInlineCell(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    toggleFrontdeskEdit: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, ToggleFrontdeskRevenueEditInput>) =>
        revenueBookRepository.toggleFrontdeskEdit(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    deferDebt: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, DeferRevenueDebtInput>) =>
        revenueBookRepository.deferDebt(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    cancelDeferDebt: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, CancelDeferRevenueDebtInput>) =>
        revenueBookRepository.cancelDeferDebt(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    bulkDeferDebt: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, BulkDeferRevenueDebtInput>) =>
        revenueBookRepository.bulkDeferDebt(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    bulkSettleDebt: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, BulkSettleRevenueDebtInput>) =>
        revenueBookRepository.bulkSettleDebt(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
    upsertTarget: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, UpsertRevenueTargetInput>) =>
        revenueBookRepository.upsertTarget(scope.hotelId, variables),
    }),
    downloadImportTemplate: defineMutation({
      mutationFn: ({ scope }: ResourceMutationContext<Scope, void>) =>
        revenueBookRepository.downloadImportTemplate(scope.hotelId),
    }),
    previewExcelImport: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, ExcelImportFileInput>) =>
        revenueBookRepository.previewExcelImport(scope.hotelId, variables),
    }),
    commitExcelImport: defineMutation({
      mutationFn: ({
        scope,
        variables,
      }: ResourceMutationContext<Scope, ExcelImportFileInput>) =>
        revenueBookRepository.commitExcelImport(scope.hotelId, variables),
      invalidates: [{ type: "query", operation: "list" }],
    }),
  },
});
