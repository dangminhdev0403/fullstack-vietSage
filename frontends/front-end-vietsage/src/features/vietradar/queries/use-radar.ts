"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { radarResource } from "../resources/radar-resource";
import type { RadarFilters, RadarScope } from "../types/radar-contract";

export function useRadar(scope: RadarScope, batchId: string) {
  const resource = radarResource.bind(scope);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<RadarFilters>({
    batchId,
    q: "",
    market: "",
    businessStatus: "",
    firstSeenFrom: "",
    firstSeenTo: "",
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

  return {
    search,
    setSearch,
    filters,
    leads,
    filter: (
      values: Partial<
        Pick<
          RadarFilters,
          | "market"
          | "businessStatus"
          | "firstSeenFrom"
          | "firstSeenTo"
          | "limit"
        >
      >,
    ) =>
      setFilters((current) => ({
        ...current,
        ...values,
        q: search.trim(),
        page: 1,
      })),
    resetFilters: () => {
      setSearch("");
      setFilters((current) => ({
        ...current,
        q: "",
        market: "",
        businessStatus: "",
        firstSeenFrom: "",
        firstSeenTo: "",
        page: 1,
      }));
    },
    goToPage: (page: number) => setFilters((current) => ({ ...current, page })),
  };
}
