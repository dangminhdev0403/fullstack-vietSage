"use client";

import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { vietQrBanksResource } from "../resources/vietqr-banks-resource";
import {
  FALLBACK_VIETQR_BANKS,
  getVietQrBankLabel,
  type VietQrBankOption,
} from "../utils/vietqr-banks";

const boundResource = vietQrBanksResource.bind({});

export function useVietQrBanks() {
  const query = useQuery({
    ...boundResource.queries.list.options(undefined),
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  });

  const banks: readonly VietQrBankOption[] = useMemo(() => {
    if (query.data && query.data.length > 0) return query.data;
    return FALLBACK_VIETQR_BANKS;
  }, [query.data]);

  const getBankShortName = useCallback(
    (code: string | null | undefined) => getVietQrBankLabel(code, banks),
    [banks],
  );

  return {
    banks,
    isLoading: query.isLoading,
    getBankShortName,
  };
}
