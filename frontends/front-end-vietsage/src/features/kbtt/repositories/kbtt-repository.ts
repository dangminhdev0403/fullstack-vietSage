import { z } from "zod";
import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import {
  kbttReconciliationSchema,
  type KbttReconciliation,
  kbttAutoSubmitConfigSchema,
  kbttAutoSubmitEnabledSchema,
  kbttAutoSubmitRunSummarySchema,
  kbttAutoSubmitStateSchema,
  kbttCatalogListSchema,
  kbttConnectionSchema,
  kbttDailyMovementsQuerySchema,
  kbttDailyMovementsResponseSchema,
  kbttDeclarationListSchema,
  kbttDeliverySchema,
  kbttDeclarationRecordSchema,
  kbttExcelExportPreviewSchema,
  kbttExcelExportQuerySchema,
  kbttOccupantDeclarationDetailSchema,
  saveKbttDraftPayloadSchema,
  type CitizenshipKind,
  type KbttAutoSubmitConfig,
  type KbttAutoSubmitEnabled,
  type KbttAutoSubmitRunSummary,
  type KbttAutoSubmitState,
  type KbttCatalogItem,
  type KbttCatalogKind,
  type KbttConnection,
  type KbttCredentials,
  type KbttDailyMovementItem,
  type KbttDailyMovementsQuery,
  type KbttDailyMovementsResponse,
  type KbttDeclarationListItem,
  type KbttPaginationQuery,
  type KbttDelivery,
  type KbttDeclarationRecord,
  type KbttDevOccupantUpdateItem,
  type KbttExcelExportPreview,
  type KbttExcelExportQuery,
  type KbttOccupantDeclarationDetail,
  type SaveKbttDraftPayload,
} from "../types/kbtt-contract";

export type PaginatedKbttDeclarations = KbttDeclarationListItem[] & {
  total?: number;
  totalPages?: number;
  page?: number;
  limit?: number;
  delivery?: KbttDelivery;
};

type DevResetResult = {
  success: boolean;
  message: string;
  resetCount: number;
  generatedCount?: number;
};

type DevUpdateResult = {
  success: boolean;
  message: string;
  updatedCount: number;
};

function connectionPath(hotelId: string) {
  return `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/connection`;
}

function autoSubmitPath(hotelId: string) {
  return `/api/owner/hotels/${encodeURIComponent(hotelId)}/kbtt/auto-submit`;
}

function declarationsPath(hotelId: string) {
  return `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/declarations`;
}

function dailyMovementsPath(hotelId: string) {
  return `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/daily-movements`;
}

function catalogPath(kind: KbttCatalogKind, parentCode?: string) {
  const path = `/api/hotel-ops/kbtt/catalogs/${kind}`;
  return parentCode
    ? `${path}?parentCode=${encodeURIComponent(parentCode)}`
    : path;
}

export const kbttRepository = {
  async ensureReconciliationSession(hotelId: string, signal?: AbortSignal): Promise<void> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/reconciliation/session`,
      { method: "POST", signal },
    );
    z.object({ ready: z.literal(true) }).parse(payload.data);
  },
  async reconciliation(hotelId: string, signal?: AbortSignal, force = false, localOnly = false): Promise<KbttReconciliation> {
    if (!localOnly) await kbttRepository.ensureReconciliationSession(hotelId, signal);
    const read = async () => {
      const payload = await requestInternalApiEnvelope<unknown>(
        `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/reconciliation?summary=true${localOnly ? "&localOnly=true" : force ? "&force=true" : ""}`,
        { method: "GET", signal },
      );
      return kbttReconciliationSchema.parse(payload.data);
    };
    const result = await read();
    if (!localOnly && (result.sources.VIETNAMESE.state === "NEEDS_LOGIN" || result.sources.FOREIGN.state === "NEEDS_LOGIN")) {
      await kbttRepository.ensureReconciliationSession(hotelId, signal);
      return read();
    }
    return result;
  },
  async connection(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<KbttConnection> {
    const payload = await requestInternalApiEnvelope<unknown>(
      connectionPath(hotelId),
      {
        method: "GET",
        signal,
      },
    );
    return kbttConnectionSchema.parse(payload.data);
  },
  async connect(
    hotelId: string,
    credentials: KbttCredentials,
  ): Promise<KbttConnection> {
    try {
      const payload = await requestInternalApiEnvelope<unknown>(
        connectionPath(hotelId),
        {
          method: "PUT",
          body: credentials,
        },
      );
      return kbttConnectionSchema.parse(payload.data);
    } finally {
      credentials.password = "";
    }
  },
  async check(hotelId: string): Promise<KbttConnection> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${connectionPath(hotelId)}/check`,
      {
        method: "POST",
      },
    );
    return kbttConnectionSchema.parse(payload.data);
  },
  async disconnect(hotelId: string): Promise<KbttConnection> {
    const payload = await requestInternalApiEnvelope<unknown>(
      connectionPath(hotelId),
      {
        method: "DELETE",
      },
    );
    return kbttConnectionSchema.parse(payload.data);
  },
  async listDeclarations(
    hotelId: string,
    params?: Partial<KbttPaginationQuery>,
    signal?: AbortSignal,
  ): Promise<PaginatedKbttDeclarations> {
    const page = params?.page ?? 1;
    const limit = params?.limit ?? 50;
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (params?.q?.trim()) query.set("q", params.q.trim());
    if (params?.status) query.set("status", params.status);
    if (params?.nationality) query.set("nationality", params.nationality);
    if (params?.checkInDate) query.set("checkInDate", params.checkInDate);
    if (params?.stayIds) query.set("stayIds", params.stayIds);
    if (params?.skipMissingIdentity) query.set("skipMissingIdentity", "true");
    const url = `${declarationsPath(hotelId)}?${query}`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "GET",
      signal,
    });
    const parsed = kbttDeclarationListSchema.parse(payload.data);
    if ("delivery" in payload && payload.delivery !== undefined) {
      Object.assign(parsed, { delivery: kbttDeliverySchema.parse(payload.delivery) });
    }
    const total =
      "total" in payload && typeof payload.total === "number"
        ? payload.total
        : undefined;
    const totalPages =
      "totalPages" in payload && typeof payload.totalPages === "number"
        ? payload.totalPages
        : undefined;

    if (total !== undefined || totalPages !== undefined) {
      Object.assign(parsed, { total, totalPages, page, limit });
    }
    return parsed;
  },
  async getDeclaration(
    hotelId: string,
    occupantId: string,
    signal?: AbortSignal,
  ): Promise<KbttOccupantDeclarationDetail> {
    const url = `${declarationsPath(hotelId)}/${encodeURIComponent(occupantId)}/draft`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "GET",
      signal,
    });
    return kbttOccupantDeclarationDetailSchema.parse(payload.data);
  },
  async listCatalog(
    kind: KbttCatalogKind,
    parentCode?: string,
    signal?: AbortSignal,
  ): Promise<KbttCatalogItem[]> {
    const payload = await requestInternalApiEnvelope<unknown>(
      catalogPath(kind, parentCode),
      {
        method: "GET",
        signal,
      },
    );
    return kbttCatalogListSchema.parse(payload.data);
  },
  async saveDraft(
    hotelId: string,
    occupantId: string,
    body: SaveKbttDraftPayload,
  ): Promise<KbttDeclarationRecord> {
    const validated = saveKbttDraftPayloadSchema.parse(body);
    const url = `${declarationsPath(hotelId)}/${encodeURIComponent(occupantId)}/draft`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "PUT",
      body: validated,
    });
    return kbttDeclarationRecordSchema.parse(payload.data);
  },
  async submit(
    hotelId: string,
    occupantId: string,
  ): Promise<KbttDeclarationRecord> {
    const url = `${declarationsPath(hotelId)}/${encodeURIComponent(occupantId)}/submit`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "POST",
    });
    return kbttDeclarationRecordSchema.parse(payload.data);
  },
  async getAutoSubmitEnabled(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<KbttAutoSubmitEnabled> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/auto-submit/enabled`,
      { method: "GET", signal },
    );
    return kbttAutoSubmitEnabledSchema.parse(payload.data);
  },
  async updateAutoSubmitEnabled(
    hotelId: string,
    state: KbttAutoSubmitEnabled,
  ): Promise<KbttAutoSubmitEnabled> {
    const payload = await requestInternalApiEnvelope<unknown>(
      `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/auto-submit/enabled`,
      { method: "PUT", body: kbttAutoSubmitEnabledSchema.parse(state) },
    );
    return kbttAutoSubmitEnabledSchema.parse(payload.data);
  },
  async getAutoSubmitConfig(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<KbttAutoSubmitState> {
    const payload = await requestInternalApiEnvelope<unknown>(
      autoSubmitPath(hotelId),
      {
        method: "GET",
        signal,
      },
    );
    return kbttAutoSubmitStateSchema.parse(payload.data);
  },
  async updateAutoSubmitConfig(
    hotelId: string,
    config: KbttAutoSubmitConfig,
  ): Promise<{ autoSubmitEnabled: boolean; autoSubmitTime: string | null }> {
    const validated = kbttAutoSubmitConfigSchema.parse(config);
    const payload = await requestInternalApiEnvelope<unknown>(
      autoSubmitPath(hotelId),
      {
        method: "PUT",
        body: validated,
      },
    );
    return payload.data as { autoSubmitEnabled: boolean; autoSubmitTime: string | null };
  },
  async testAutoSubmit(
    hotelId: string,
    dryRun = true,
  ): Promise<KbttAutoSubmitRunSummary> {
    const url = `${autoSubmitPath(hotelId)}?mode=${dryRun ? "dry-run" : "live"}`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "POST",
    });
    return kbttAutoSubmitRunSummarySchema.parse(payload.data);
  },
  async scheduleAutoSubmit(hotelId: string, mode: "dry-run" | "live") {
    const payload = await requestInternalApiEnvelope<unknown>(
      `${autoSubmitPath(hotelId)}?mode=schedule`,
      { method: "POST", body: { mode } },
    );
    return kbttAutoSubmitRunSummarySchema.parse(payload.data);
  },
  async cancelScheduledAutoSubmit(hotelId: string) {
    const payload = await requestInternalApiEnvelope<{ cancelled: boolean }>(
      `${autoSubmitPath(hotelId)}?mode=cancel`,
      { method: "DELETE" },
    );
    return payload.data;
  },
  async devResetDeclarations(
    hotelId: string,
    options?: { generateNewIdentityNumbers?: boolean },
  ): Promise<DevResetResult> {
    const url = `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/dev?action=reset`;
    const payload = await requestInternalApiEnvelope<DevResetResult>(url, {
      method: "POST",
      body: options ?? {},
    });
    return payload.data;
  },
  async devUpdateOccupants(
    hotelId: string,
    occupants: KbttDevOccupantUpdateItem[],
  ): Promise<DevUpdateResult> {
    const url = `/api/hotel-ops/hotels/${encodeURIComponent(hotelId)}/kbtt/dev?action=update-occupants`;
    const payload = await requestInternalApiEnvelope<DevUpdateResult>(url, {
      method: "POST",
      body: { occupants },
    });
    return payload.data;
  },
  async dailyMovements(
    hotelId: string,
    params: KbttDailyMovementsQuery,
    signal?: AbortSignal,
  ): Promise<KbttDailyMovementsResponse> {
    const validated = kbttDailyMovementsQuerySchema.parse(params);
    const query = new URLSearchParams({
      date: validated.date,
      kind: validated.kind,
      page: String(validated.page),
      limit: String(validated.limit),
    });
    if (validated.q) query.set("q", validated.q);
    const url = `${dailyMovementsPath(hotelId)}?${query.toString()}`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "GET",
      signal,
    });
    return kbttDailyMovementsResponseSchema.parse(payload.data);
  },
  async clearDeclaration(
    hotelId: string,
    occupantId: string,
    action: "MARK_SUBMITTED" | "DISMISS" | "DELETE" = "MARK_SUBMITTED",
  ): Promise<{ success: boolean; message: string }> {
    const url = `/api/owner/hotels/${encodeURIComponent(hotelId)}/kbtt/declarations/${encodeURIComponent(occupantId)}/clear`;
    const payload = await requestInternalApiEnvelope<{ success: boolean; message: string }>(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    return payload.data;
  },
  async previewExportExcel(
    hotelId: string,
    params?: Partial<KbttExcelExportQuery>,
    signal?: AbortSignal,
  ): Promise<KbttExcelExportPreview> {
    const validated = kbttExcelExportQuerySchema.parse(params ?? {});
    const query = new URLSearchParams();
    if (validated.q) query.set("q", validated.q);
    if (validated.status) query.set("status", validated.status);
    if (validated.nationality) query.set("nationality", validated.nationality);
    if (validated.checkInDate) query.set("checkInDate", validated.checkInDate);
    if (validated.includeSubmitted) query.set("includeSubmitted", "true");
    if (validated.rebaseOutOfWindowToToday) {
      query.set("rebaseOutOfWindowToToday", "true");
    }
    const qs = query.toString();
    const url = `${declarationsPath(hotelId)}/export-excel/preview${qs ? `?${qs}` : ""}`;
    const payload = await requestInternalApiEnvelope<unknown>(url, {
      method: "GET",
      signal,
    });
    return kbttExcelExportPreviewSchema.parse(payload.data);
  },
  async downloadExportExcel(
    hotelId: string,
    kind: CitizenshipKind,
    params?: Partial<KbttExcelExportQuery>,
  ): Promise<{ blob: Blob; filename: string }> {
    const validated = kbttExcelExportQuerySchema.parse(params ?? {});
    const query = new URLSearchParams({ kind });
    if (validated.q) query.set("q", validated.q);
    if (validated.status) query.set("status", validated.status);
    if (validated.nationality) query.set("nationality", validated.nationality);
    if (validated.checkInDate) query.set("checkInDate", validated.checkInDate);
    if (validated.includeSubmitted) query.set("includeSubmitted", "true");
    if (validated.rebaseOutOfWindowToToday) {
      query.set("rebaseOutOfWindowToToday", "true");
    }
    const url = `${declarationsPath(hotelId)}/export-excel/download?${query.toString()}`;
    const response = await fetch(url, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      let message = "Không thể tải file Excel BCA.";
      try {
        const errPayload = (await response.json()) as {
          message?: string;
          data?: { detail?: string };
        };
        if (errPayload?.data?.detail) message = errPayload.data.detail;
        else if (errPayload?.message) message = errPayload.message;
      } catch {
        // Keep default message
      }
      throw new Error(message);
    }
    const disposition = response.headers.get("content-disposition") ?? "";
    const match = /filename="([^"]+)"/i.exec(disposition);
    const filename =
      match?.[1] ??
      (kind === "VIETNAMESE"
        ? "BCA-TBLT-VietNam.xlsx"
        : "BCA-KBTT-NuocNgoai.xlsx");
    const blob = await response.blob();
    return { blob, filename };
  },
};

