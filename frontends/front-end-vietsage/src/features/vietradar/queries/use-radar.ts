"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { HttpError } from "@/core/http/http-error";
import { radarResource } from "../resources/radar-resource";
import type { RadarFilters, RadarScope } from "../types/radar-contract";

export function useRadar(scope: RadarScope, batchId: string) {
  const resource = radarResource.bind(scope);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<RadarFilters>({
    batchId,
    q: "",
    market: "",
    status: "",
    page: 1,
    limit: 25,
  });
  useEffect(() => {
    const q = search.trim();
    if (q === filters.q) return;
    const timer = setTimeout(() => {
      setFilters((current) => ({ ...current, q, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [search, filters.q]);

  const leads = useQuery({
    ...resource.queries.leads.options(filters),
    enabled: Boolean(scope.userId),
    placeholderData: keepPreviousData,
  });
  const change = useMutation(
    resource.mutations.change.options({
      onError: ({ error, client, cache }) => {
        if (
          error instanceof HttpError &&
          [403, 404, 409].includes(error.status)
        ) {
          return cache.queries.leads.invalidateAll(client);
        }
      },
    }),
  );

  return {
    search,
    setSearch,
    filters,
    leads,
    change,
    filter: (
      values: Partial<Pick<RadarFilters, "market" | "status" | "limit">>,
    ) =>
      setFilters((current) => ({
        ...current,
        ...values,
        q: search.trim(),
        page: 1,
      })),
    goToPage: (page: number) => setFilters((current) => ({ ...current, page })),
  };
}
