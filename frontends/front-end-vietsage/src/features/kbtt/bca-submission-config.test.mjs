import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { createRequire } from "node:module";
import { QueryClient } from "@tanstack/react-query";
import * as queryResource from "@dangminhdev04032005/query-resource";
import * as contracts from "./types/bca-submission-contract.ts";

const require = createRequire(import.meta.url);

function loadTs(file, imports) {
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "exports", "module", code)(
    (name) => (name in imports ? imports[name] : require(name)),
    mod.exports,
    mod,
  );
  return mod.exports;
}

function setup(transport) {
  const repositoryMod = loadTs("./repositories/bca-submission-repository.ts", {
    "@/core/http/internal-api-client": { requestInternalApiEnvelope: transport },
    "../types/bca-submission-contract": contracts,
  });
  const resourceMod = loadTs("./resources/bca-submission-resource.ts", {
    "@dangminhdev04032005/query-resource": queryResource,
    "../repositories/bca-submission-repository": repositoryMod,
  });
  return {
    repository: repositoryMod.bcaSubmissionRepository,
    resource: resourceMod.bcaSubmissionResource,
  };
}

test("bca-submission contract validates unlimited and limited config responses", () => {
  const base = {
    tenantId: "t1",
    hotelId: "h1",
    dailySubmissionLimit: null,
    isUnlimited: true,
    backlogProcessingEnabled: true,
    dateNormalizationPolicy: "STRICT_WINDOW",
    batchSize: 50,
    maxConcurrency: 1,
    rateLimitPerMinute: 30,
    maxRetryAttempts: 5,
    retryBaseDelaySeconds: 60,
    retryMaxDelaySeconds: 3600,
    timezone: "Asia/Ho_Chi_Minh",
    autoSubmitEnabled: true,
    connectionStatus: "CONNECTED",
    updatedAt: null,
    usageToday: {
      dayYmd: "2026-12-06",
      submittedCount: 0,
      inFlightCount: 0,
      dailyLimit: null,
      remainingCount: null,
    },
  };
  assert.equal(contracts.bcaSubmissionConfigSchema.parse(base).isUnlimited, true);
  assert.equal(
    contracts.patchBcaSubmissionConfigPayloadSchema.safeParse({ dailySubmissionLimit: 0 }).success,
    false,
  );
  assert.equal(
    contracts.patchBcaSubmissionConfigPayloadSchema.safeParse({ dailySubmissionLimit: 25 }).success,
    true,
  );
});

test("bcaSubmissionRepository targets owner BFF endpoints and encodes hotelId/id safely", async () => {
  const calls = [];
  const { repository } = setup(async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/retry")) {
      return {
        data: {
          id: "sub/1",
          submissionStatus: "PENDING",
          dispatchedImmediately: false,
          message: "OK",
        },
      };
    }
    return {
      data: {
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 1,
      },
    };
  });

  await repository.listSubmissions("h/1", { status: "MANUAL_REVIEW", expiredOnly: true, q: "101" });
  await repository.retrySubmission("h/1", "sub/1", { confirmReconciledNotOnBca: true });

  assert.equal(
    calls[0].url,
    "/api/owner/hotels/h%2F1/kbtt/submissions?page=1&limit=20&status=MANUAL_REVIEW&expiredOnly=true&q=101",
  );
  assert.equal(calls[1].url, "/api/owner/hotels/h%2F1/kbtt/submissions/sub%2F1/retry");
  assert.deepEqual(calls[1].options.body, { confirmReconciledNotOnBca: true });
});

test("bcaSubmissionResource isolates cache keys per hotel and invalidates scoped config queries", async () => {
  const { resource } = setup(async (_url, options) => {
    const limit = options?.body?.dailySubmissionLimit ?? 10;
    return {
      data: {
        tenantId: "t1",
        hotelId: "a",
        dailySubmissionLimit: limit,
        isUnlimited: limit === null,
        backlogProcessingEnabled: true,
        dateNormalizationPolicy: "STRICT_WINDOW",
        batchSize: 50,
        maxConcurrency: 1,
        rateLimitPerMinute: 30,
        maxRetryAttempts: 5,
        retryBaseDelaySeconds: 60,
        retryMaxDelaySeconds: 3600,
        timezone: "Asia/Ho_Chi_Minh",
        autoSubmitEnabled: true,
        connectionStatus: "CONNECTED",
        updatedAt: "2026-12-06T02:00:00.000Z",
        usageToday: {
          dayYmd: "2026-12-06",
          submittedCount: 1,
          inFlightCount: 0,
          dailyLimit: limit,
          remainingCount: limit === null ? null : limit - 1,
        },
      },
    };
  });

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  try {
    const hotelA = resource.bind({ hotelId: "hotel-a" });
    const hotelB = resource.bind({ hotelId: "hotel-b" });
    await hotelA.queries.submissionConfig.fetch(qc, undefined);
    await hotelB.queries.submissionConfig.fetch(qc, undefined);

    await qc
      .getMutationCache()
      .build(qc, hotelA.mutations.updateSubmissionConfig.options())
      .execute({ dailySubmissionLimit: 25 });

    assert.equal(qc.getQueryState(hotelA.queries.submissionConfig.key(undefined))?.isInvalidated, true);
    assert.equal(qc.getQueryState(hotelB.queries.submissionConfig.key(undefined))?.isInvalidated, false);
  } finally {
    qc.clear();
  }
});

test("KbttConnectionPage and lawful simplified BCA surfaces enforce centered modals, no unlawful limits/exemptions, and select-box manual submit", () => {
  const connectionPage = readFileSync(
    new URL("./components/kbtt-connection-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(connectionPage, /Kết nối tài khoản/);
  assert.match(connectionPage, /Cấu hình gửi BCA/);
  assert.doesNotMatch(connectionPage, /type="time"|Lưu giờ gửi/);

  const configTab = readFileSync(
    new URL("./components/kbtt-submission-config-tab.tsx", import.meta.url),
    "utf8",
  );
  assert.match(configTab, /KbttAutoSubmitSwitch/);
  assert.match(configTab, /Chế độ gửi khai báo lưu trú BCA/);
  assert.doesNotMatch(configTab, /KbttCccdExceptionsSection/);
  assert.doesNotMatch(configTab, /Giới hạn số lượng\/ngày|dailyLimitText|batchSizeText/);

  const reconciliation = readFileSync(
    new URL("./components/in-house-reconciliation.tsx", import.meta.url),
    "utf8",
  );
  assert.match(reconciliation, /type="checkbox"/);
  assert.match(reconciliation, /submitSelectedBatch/);
  assert.match(reconciliation, /Chế độ gửi BCA thủ công đang bật/);

  const declarationsPage = readFileSync(
    new URL("./components/kbtt-declarations-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(declarationsPage, /type="checkbox"/);
  assert.match(declarationsPage, /Gửi BCA đã chọn/);

  for (const file of [
    "./components/kbtt-submission-config-tab.tsx",
    "./components/kbtt-submission-history-table.tsx",
    "./components/kbtt-submission-detail-modal.tsx",
    "./components/in-house-reconciliation.tsx",
  ]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(src, /fixed\s+inset-y-0\s+right-0/, `${file} must not use a right side drawer`);
    assert.doesNotMatch(src, /window\.(alert|confirm)\(/, `${file} must use SwalVietSage`);
    assert.doesNotMatch(src, /localStorage|sessionStorage/, `${file} must use Zustand store`);
  }
});
