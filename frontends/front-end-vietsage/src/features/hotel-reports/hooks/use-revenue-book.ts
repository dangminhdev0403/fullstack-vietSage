"use client";

import { useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { revenueBookResource } from "../resources/revenue-book-resource";
import type {
  CancelDeferRevenueDebtInput,
  CollectRevenueInput,
  CreateRevenueEntryInput,
  DeferRevenueDebtInput,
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
  const cancel = useMutation(resource.mutations.void.options());
  const note = useMutation(resource.mutations.updateNote.options());
  const defer = useMutation(resource.mutations.deferDebt.options());
  const cancelDefer = useMutation(resource.mutations.cancelDeferDebt.options());
  return {
    ...query,
    busy:
      create.isPending ||
      update.isPending ||
      collect.isPending ||
      collectReceivable.isPending ||
      cancel.isPending ||
      note.isPending ||
      defer.isPending ||
      cancelDefer.isPending,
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
    async deferDebt(body: DeferRevenueDebtInput) {
      await defer.mutateAsync(body);
    },
    async cancelDeferDebt(body: CancelDeferRevenueDebtInput) {
      await cancelDefer.mutateAsync(body);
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
