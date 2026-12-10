#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const CATALOG_REL_PATH = 'docs/testing/regression-catalog.json';
export const MARKDOWN_REL_PATH = 'docs/testing/REGRESSION_CATALOG.md';
export const VISUAL_CASES_REL_PATH = 'tools/visual-tests/cases.json';

export const VALID_SEVERITIES = ['P0', 'P1', 'P2'];
export const VALID_STATUSES = ['active', 'open_bug', 'known_open_audit', 'retired'];
export const VALID_ROLES = [
  'TENANT_OWNER',
  'HOTEL_FRONTDESK',
  'HOTEL_FRONTDESK_ROOM_SCOPED',
  'HOTEL_HOUSEKEEPING',
  'SUPER_ADMIN',
  'GUEST_PUBLIC',
];
export const VALID_AUTOMATION_LEVELS = ['none', 'partial', 'unit', 'e2e'];
export const VALID_VERIFY_RESULTS = ['pass', 'fail', 'gap', 'blocked', 'unverified_in_browser'];

const ID_PATTERN = /^REG-[A-Z0-9]+-\d{3,}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SEVERITY_ORDER = { P0: 0, P1: 1, P2: 2 };

function joinClean(items, separator = '; ') {
  return items.map((item) => String(item).trim().replace(/[.;]\s*$/, '')).join(separator);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizePosix(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function isValidRepoRelativePath(p) {
  if (!isNonEmptyString(p)) return false;
  if (p.includes('\\')) return false;
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return false;
  const parts = p.split('/');
  if (parts.some((seg) => seg === '' || seg === '.' || seg === '..')) return false;
  return true;
}

function escapeMdCell(text) {
  return String(text ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

export function resolvePaths(rootDir = DEFAULT_ROOT) {
  const root = path.resolve(rootDir);
  return {
    rootDir: root,
    catalogPath: path.join(root, CATALOG_REL_PATH),
    markdownPath: path.join(root, MARKDOWN_REL_PATH),
    visualCasesPath: path.join(root, VISUAL_CASES_REL_PATH),
  };
}

export function loadCatalog(rootDir = DEFAULT_ROOT) {
  const { catalogPath } = resolvePaths(rootDir);
  if (!fs.existsSync(catalogPath)) {
    throw new Error(`Catalog file not found: ${catalogPath}`);
  }
  const raw = fs.readFileSync(catalogPath, 'utf8');
  return JSON.parse(raw);
}

export function saveCatalog(catalog, rootDir = DEFAULT_ROOT) {
  const { catalogPath } = resolvePaths(rootDir);
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
}

function loadVisualCaseIds(rootDir) {
  const { visualCasesPath } = resolvePaths(rootDir);
  if (!fs.existsSync(visualCasesPath)) {
    return { exists: false, ids: new Set(), path: visualCasesPath };
  }
  const parsed = JSON.parse(fs.readFileSync(visualCasesPath, 'utf8'));
  const ids = new Set();
  if (Array.isArray(parsed?.cases)) {
    for (const entry of parsed.cases) {
      if (isNonEmptyString(entry?.id)) {
        ids.add(entry.id);
      }
    }
  }
  return { exists: true, ids, path: visualCasesPath };
}

export function validateCaseEntry(entry, context) {
  const errors = [];
  const { domainKeys, rootDir, visualCases, label } = context;
  const prefix = label ?? (isNonEmptyString(entry?.id) ? entry.id : 'case');

  if (!isPlainObject(entry)) {
    return [`${prefix}: entry must be a JSON object`];
  }

  if (!isNonEmptyString(entry.id) || !ID_PATTERN.test(entry.id)) {
    errors.push(`${prefix}: invalid "id" (expected format REG-<AREA>-<NNN>)`);
  }
  if (!isNonEmptyString(entry.title)) {
    errors.push(`${prefix}: "title" must be a non-empty string`);
  }
  if (!isNonEmptyString(entry.domain) || !domainKeys.has(entry.domain)) {
    errors.push(
      `${prefix}: invalid "domain" (${JSON.stringify(entry.domain)}); expected one of: ${[...domainKeys].join(', ')}`,
    );
  }
  if (!VALID_SEVERITIES.includes(entry.severity)) {
    errors.push(`${prefix}: invalid "severity" (${JSON.stringify(entry.severity)})`);
  }
  if (!VALID_STATUSES.includes(entry.status)) {
    errors.push(`${prefix}: invalid "status" (${JSON.stringify(entry.status)})`);
  }
  if (!Number.isInteger(entry.regressionCount) || entry.regressionCount < 0) {
    errors.push(`${prefix}: "regressionCount" must be an integer >= 0`);
  }

  if (!isPlainObject(entry.origin)) {
    errors.push(`${prefix}: "origin" must be an object`);
  } else {
    if (!isNonEmptyString(entry.origin.date) || !DATE_PATTERN.test(entry.origin.date)) {
      errors.push(`${prefix}: "origin.date" must match YYYY-MM-DD`);
    }
    if (!isNonEmptyString(entry.origin.source)) {
      errors.push(`${prefix}: "origin.source" must be a non-empty string`);
    }
    if (entry.origin.commit !== null && !isNonEmptyString(entry.origin.commit)) {
      errors.push(`${prefix}: "origin.commit" must be a non-empty string or null`);
    }
  }

  if (!Array.isArray(entry.roles) || entry.roles.length === 0) {
    errors.push(`${prefix}: "roles" must be a non-empty array`);
  } else {
    const seenRoles = new Set();
    for (const role of entry.roles) {
      if (!VALID_ROLES.includes(role)) {
        errors.push(`${prefix}: invalid role ${JSON.stringify(role)}`);
      }
      if (seenRoles.has(role)) {
        errors.push(`${prefix}: duplicate role ${JSON.stringify(role)}`);
      }
      seenRoles.add(role);
    }
  }

  if (!Array.isArray(entry.routes) || entry.routes.length === 0) {
    errors.push(`${prefix}: "routes" must be a non-empty array of route patterns`);
  } else {
    for (const route of entry.routes) {
      if (!isNonEmptyString(route) || !route.startsWith('/')) {
        errors.push(`${prefix}: invalid route ${JSON.stringify(route)} (must start with "/")`);
      }
    }
  }

  if (!Array.isArray(entry.affectedFiles) || entry.affectedFiles.length === 0) {
    errors.push(`${prefix}: "affectedFiles" must be a non-empty array`);
  } else {
    const seenFiles = new Set();
    for (const fileRel of entry.affectedFiles) {
      if (!isValidRepoRelativePath(fileRel)) {
        errors.push(`${prefix}: invalid affectedFiles path ${JSON.stringify(fileRel)}`);
        continue;
      }
      if (seenFiles.has(fileRel)) {
        errors.push(`${prefix}: duplicate affectedFiles path ${JSON.stringify(fileRel)}`);
        continue;
      }
      seenFiles.add(fileRel);
      const absPath = path.join(rootDir, fileRel);
      if (!fs.existsSync(absPath)) {
        errors.push(`${prefix}: affectedFiles path does not exist on disk: ${fileRel}`);
      }
    }
  }

  if (!isNonEmptyString(entry.symptom)) {
    errors.push(`${prefix}: "symptom" must be a non-empty string`);
  }
  if (!isNonEmptyString(entry.rootCause)) {
    errors.push(`${prefix}: "rootCause" must be a non-empty string`);
  }

  if (!Array.isArray(entry.preconditions)) {
    errors.push(`${prefix}: "preconditions" must be an array of strings`);
  } else {
    for (const item of entry.preconditions) {
      if (!isNonEmptyString(item)) {
        errors.push(`${prefix}: "preconditions" entries must be non-empty strings`);
        break;
      }
    }
  }

  if (!Array.isArray(entry.steps) || entry.steps.length === 0) {
    errors.push(`${prefix}: "steps" must be a non-empty array of strings`);
  } else {
    for (const item of entry.steps) {
      if (!isNonEmptyString(item)) {
        errors.push(`${prefix}: "steps" entries must be non-empty strings`);
        break;
      }
    }
  }

  if (!Array.isArray(entry.expectedInvariants) || entry.expectedInvariants.length === 0) {
    errors.push(`${prefix}: "expectedInvariants" must be a non-empty array of strings`);
  } else {
    for (const item of entry.expectedInvariants) {
      if (!isNonEmptyString(item)) {
        errors.push(`${prefix}: "expectedInvariants" entries must be non-empty strings`);
        break;
      }
    }
  }

  if (!isPlainObject(entry.automation)) {
    errors.push(`${prefix}: "automation" must be an object`);
  } else {
    if (!VALID_AUTOMATION_LEVELS.includes(entry.automation.level)) {
      errors.push(`${prefix}: invalid "automation.level" (${JSON.stringify(entry.automation.level)})`);
    }
    if (!Array.isArray(entry.automation.unitTests)) {
      errors.push(`${prefix}: "automation.unitTests" must be an array`);
    } else {
      const seenTests = new Set();
      for (const testRel of entry.automation.unitTests) {
        if (!isValidRepoRelativePath(testRel)) {
          errors.push(`${prefix}: invalid automation.unitTests path ${JSON.stringify(testRel)}`);
          continue;
        }
        if (seenTests.has(testRel)) {
          errors.push(`${prefix}: duplicate automation.unitTests path ${JSON.stringify(testRel)}`);
          continue;
        }
        seenTests.add(testRel);
        const absPath = path.join(rootDir, testRel);
        if (!fs.existsSync(absPath)) {
          errors.push(`${prefix}: automation.unitTests path does not exist on disk: ${testRel}`);
        }
      }
    }
    if (typeof entry.automation.browserRequired !== 'boolean') {
      errors.push(`${prefix}: "automation.browserRequired" must be a boolean`);
    }
    if (entry.automation.visualCaseId !== null) {
      if (!isNonEmptyString(entry.automation.visualCaseId)) {
        errors.push(`${prefix}: "automation.visualCaseId" must be a non-empty string or null`);
      } else if (!visualCases.exists) {
        errors.push(`${prefix}: visual cases manifest not found at ${VISUAL_CASES_REL_PATH}`);
      } else if (!visualCases.ids.has(entry.automation.visualCaseId)) {
        errors.push(
          `${prefix}: automation.visualCaseId ${JSON.stringify(entry.automation.visualCaseId)} not found in ${VISUAL_CASES_REL_PATH}`,
        );
      }
    }
    if (
      entry.automation.dbFixtureScenario !== null &&
      !isNonEmptyString(entry.automation.dbFixtureScenario)
    ) {
      errors.push(`${prefix}: "automation.dbFixtureScenario" must be a non-empty string or null`);
    }
    if (typeof entry.automation.safeInProd !== 'boolean') {
      errors.push(`${prefix}: "automation.safeInProd" must be a boolean`);
    }
    if (
      entry.automation.requiresUserApprovalOnRealBca !== undefined &&
      typeof entry.automation.requiresUserApprovalOnRealBca !== 'boolean'
    ) {
      errors.push(`${prefix}: "automation.requiresUserApprovalOnRealBca" must be a boolean when present`);
    }
  }

  if (!isPlainObject(entry.lastVerified)) {
    errors.push(`${prefix}: "lastVerified" must be an object`);
  } else {
    if (
      entry.lastVerified.date !== null &&
      (!isNonEmptyString(entry.lastVerified.date) || !DATE_PATTERN.test(entry.lastVerified.date))
    ) {
      errors.push(`${prefix}: "lastVerified.date" must match YYYY-MM-DD or be null`);
    }
    if (entry.lastVerified.commit !== null && !isNonEmptyString(entry.lastVerified.commit)) {
      errors.push(`${prefix}: "lastVerified.commit" must be a non-empty string or null`);
    }
    if (!VALID_VERIFY_RESULTS.includes(entry.lastVerified.result)) {
      errors.push(`${prefix}: invalid "lastVerified.result" (${JSON.stringify(entry.lastVerified.result)})`);
    }
    if (
      entry.lastVerified.note !== undefined &&
      entry.lastVerified.note !== null &&
      typeof entry.lastVerified.note !== 'string'
    ) {
      errors.push(`${prefix}: "lastVerified.note" must be a string when present`);
    }
  }

  return errors;
}

export function validateCatalog(catalog, { rootDir = DEFAULT_ROOT, checkMd = false } = {}) {
  const errors = [];
  const { markdownPath } = resolvePaths(rootDir);

  if (!isPlainObject(catalog)) {
    return { valid: false, errors: ['Catalog root must be a JSON object'] };
  }
  if (catalog.version !== 1) {
    errors.push(`Invalid top-level "version" (expected 1, got ${JSON.stringify(catalog.version)})`);
  }
  if (!isNonEmptyString(catalog.updatedAt) || !DATE_PATTERN.test(catalog.updatedAt)) {
    errors.push(`Invalid top-level "updatedAt" (expected YYYY-MM-DD, got ${JSON.stringify(catalog.updatedAt)})`);
  }
  if (!isPlainObject(catalog.domains) || Object.keys(catalog.domains).length === 0) {
    errors.push('Top-level "domains" must be a non-empty object');
  } else {
    for (const [key, label] of Object.entries(catalog.domains)) {
      if (!isNonEmptyString(key) || !isNonEmptyString(label)) {
        errors.push(`Invalid domain entry for key ${JSON.stringify(key)}`);
      }
    }
  }

  const domainKeys = new Set(isPlainObject(catalog.domains) ? Object.keys(catalog.domains) : []);
  const visualCases = loadVisualCaseIds(rootDir);

  if (!Array.isArray(catalog.cases) || catalog.cases.length === 0) {
    errors.push('Top-level "cases" must be a non-empty array');
  } else {
    const seenIds = new Set();
    catalog.cases.forEach((entry, index) => {
      const label = isNonEmptyString(entry?.id) ? entry.id : `cases[${index}]`;
      if (isNonEmptyString(entry?.id)) {
        if (seenIds.has(entry.id)) {
          errors.push(`${label}: duplicate case id`);
        }
        seenIds.add(entry.id);
      }
      errors.push(
        ...validateCaseEntry(entry, {
          domainKeys,
          rootDir,
          visualCases,
          label,
        }),
      );
    });
  }

  if (checkMd && errors.length === 0) {
    const expectedMd = renderMarkdown(catalog);
    if (!fs.existsSync(markdownPath)) {
      errors.push(`Rendered Markdown file missing: ${MARKDOWN_REL_PATH}. Run: node scripts/regression-catalog.mjs render`);
    } else {
      const actualMd = fs.readFileSync(markdownPath, 'utf8').replace(/\r\n/g, '\n');
      if (actualMd !== expectedMd) {
        errors.push(
          `${MARKDOWN_REL_PATH} is out of date vs ${CATALOG_REL_PATH}. Run: node scripts/regression-catalog.mjs render`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function buildSummary(catalog) {
  const cases = catalog.cases ?? [];
  const domains = catalog.domains ?? {};
  const byStatus = Object.fromEntries(VALID_STATUSES.map((s) => [s, 0]));
  const bySeverity = Object.fromEntries(VALID_SEVERITIES.map((s) => [s, 0]));
  const byDomain = Object.fromEntries(
    Object.keys(domains).map((d) => [
      d,
      { label: domains[d], total: 0, P0: 0, P1: 0, P2: 0, unitCovered: 0, openIssues: 0 },
    ]),
  );

  let nonRetiredCount = 0;
  let nonRetiredWithUnitTests = 0;
  let browserRequiredCount = 0;
  let visualLinkedCount = 0;
  const p0WithoutUnitTests = [];
  const repeatedRegressions = [];
  const openBugs = [];
  const knownOpenAudits = [];

  for (const c of cases) {
    byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
    bySeverity[c.severity] = (bySeverity[c.severity] ?? 0) + 1;

    const d = byDomain[c.domain];
    if (d) {
      d.total += 1;
      d[c.severity] = (d[c.severity] ?? 0) + 1;
      if ((c.automation?.unitTests?.length ?? 0) > 0) d.unitCovered += 1;
      if (c.status === 'open_bug' || c.status === 'known_open_audit') d.openIssues += 1;
    }

    const hasUnitTests = (c.automation?.unitTests?.length ?? 0) > 0;
    if (c.status !== 'retired') {
      nonRetiredCount += 1;
      if (hasUnitTests) nonRetiredWithUnitTests += 1;
    }
    if (c.automation?.browserRequired) browserRequiredCount += 1;
    if (c.automation?.visualCaseId) visualLinkedCount += 1;

    if (c.severity === 'P0' && c.status !== 'retired' && !hasUnitTests) {
      p0WithoutUnitTests.push(c);
    }
    if (c.regressionCount >= 2) {
      repeatedRegressions.push(c);
    }
    if (c.status === 'open_bug') {
      openBugs.push(c);
    }
    if (c.status === 'known_open_audit') {
      knownOpenAudits.push(c);
    }
  }

  const unitCoveragePct =
    nonRetiredCount === 0 ? 0 : Math.round((nonRetiredWithUnitTests / nonRetiredCount) * 1000) / 10;

  return {
    total: cases.length,
    updatedAt: catalog.updatedAt,
    nonRetiredCount,
    nonRetiredWithUnitTests,
    unitCoveragePct,
    browserRequiredCount,
    visualLinkedCount,
    byStatus,
    bySeverity,
    byDomain,
    p0WithoutUnitTests,
    repeatedRegressions,
    openBugs,
    knownOpenAudits,
  };
}

export function renderMarkdown(catalog) {
  const stats = buildSummary(catalog);
  const lines = [];

  lines.push(
    `<!-- AUTO-GENERATED FROM ${CATALOG_REL_PATH} — DO NOT EDIT MANUALLY. Run: node scripts/regression-catalog.mjs render -->`,
  );
  lines.push('');
  lines.push('# VietSage Regression Catalog');
  lines.push('');
  lines.push(
    `> **Source of Truth:** \`${CATALOG_REL_PATH}\` | **Version:** \`${catalog.version}\` | **Updated:** \`${catalog.updatedAt}\` | **Total Cases:** **${stats.total}**`,
  );
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | ---: |');
  lines.push(`| Total Regression Cases | ${stats.total} |`);
  lines.push(
    `| By Status | active: ${stats.byStatus.active} · open_bug: ${stats.byStatus.open_bug} · known_open_audit: ${stats.byStatus.known_open_audit} · retired: ${stats.byStatus.retired} |`,
  );
  lines.push(`| By Severity | P0: ${stats.bySeverity.P0} · P1: ${stats.bySeverity.P1} · P2: ${stats.bySeverity.P2} |`);
  lines.push(
    `| Unit-Test Coverage (non-retired) | ${stats.nonRetiredWithUnitTests}/${stats.nonRetiredCount} (${stats.unitCoveragePct}%) |`,
  );
  lines.push(`| Browser-Required Cases | ${stats.browserRequiredCount} |`);
  lines.push(`| Visual-Test Linked Cases | ${stats.visualLinkedCount} |`);
  lines.push(`| Repeated Regressions (count >= 2) | ${stats.repeatedRegressions.length} |`);
  lines.push(`| P0 Cases Missing Unit Tests | ${stats.p0WithoutUnitTests.length} |`);
  lines.push('');
  lines.push('### Breakdown by Domain');
  lines.push('');
  lines.push('| Domain | Description | Total | P0 | P1 | P2 | Unit Covered | Open Bugs/Audits |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const [domainKey, info] of Object.entries(stats.byDomain)) {
    lines.push(
      `| \`${escapeMdCell(domainKey)}\` | ${escapeMdCell(info.label)} | ${info.total} | ${info.P0} | ${info.P1} | ${info.P2} | ${info.unitCovered}/${info.total} | ${info.openIssues} |`,
    );
  }
  lines.push('');

  const openItems = [...stats.openBugs, ...stats.knownOpenAudits];
  lines.push('## Open Bugs & Known Audit Gaps');
  lines.push('');
  if (openItems.length === 0) {
    lines.push('_None._');
  } else {
    lines.push('| ID | Status | Sev | Domain | Title | Last Verified | Origin |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const c of openItems) {
      const lv = `${c.lastVerified.result}${c.lastVerified.date ? ` (${c.lastVerified.date})` : ''}`;
      lines.push(
        `| \`${escapeMdCell(c.id)}\` | \`${escapeMdCell(c.status)}\` | **${escapeMdCell(c.severity)}** | \`${escapeMdCell(c.domain)}\` | ${escapeMdCell(c.title)} | ${escapeMdCell(lv)} | ${escapeMdCell(c.origin.source)} |`,
      );
    }
  }
  lines.push('');

  lines.push('## CLI Quick Commands');
  lines.push('');
  lines.push('```bash');
  lines.push('# Validate JSON schema, existing file paths, visual case IDs, and Markdown freshness');
  lines.push('node scripts/regression-catalog.mjs validate --check-md');
  lines.push('');
  lines.push('# Regenerate this Markdown file from docs/testing/regression-catalog.json');
  lines.push('node scripts/regression-catalog.mjs render');
  lines.push('');
  lines.push('# Show coverage, P0 gaps, repeated regressions, and open issues');
  lines.push('node scripts/regression-catalog.mjs summary');
  lines.push('');
  lines.push('# Query regression checklist impacted by uncommitted local changes (+ P0 smoke)');
  lines.push('node scripts/regression-catalog.mjs query --changed --include-p0-smoke');
  lines.push('');
  lines.push('# Query impacted cases since a base branch/ref');
  lines.push('node scripts/regression-catalog.mjs query --changed --since origin/master');
  lines.push('');
  lines.push('# Filter by domain, priority, role, status, browser-only, or missing unit tests');
  lines.push('node scripts/regression-catalog.mjs query --domain checkout --priority P0');
  lines.push('node scripts/regression-catalog.mjs query --role HOTEL_FRONTDESK --browser-only');
  lines.push('node scripts/regression-catalog.mjs query --needs-unit-test --json');
  lines.push('');
  lines.push('# Add a new case from JSON file or stdin, then auto-render');
  lines.push('node scripts/regression-catalog.mjs add --file path/to/new-case.json');
  lines.push('');
  lines.push('# Record verification result on a case (auto-detects HEAD short SHA)');
  lines.push('node scripts/regression-catalog.mjs verify --id REG-CHK-001 --result pass');
  lines.push('```');
  lines.push('');

  lines.push('## Cases by Domain');
  lines.push('');

  const casesByDomain = new Map(Object.keys(catalog.domains).map((k) => [k, []]));
  for (const c of catalog.cases) {
    if (!casesByDomain.has(c.domain)) casesByDomain.set(c.domain, []);
    casesByDomain.get(c.domain).push(c);
  }

  for (const [domainKey, domainLabel] of Object.entries(catalog.domains)) {
    const domainCases = casesByDomain.get(domainKey) ?? [];
    lines.push(`### ${domainLabel} (\`${domainKey}\` — ${domainCases.length})`);
    lines.push('');
    if (domainCases.length === 0) {
      lines.push('_No cases recorded in this domain._');
      lines.push('');
      continue;
    }

    lines.push('| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |');
    lines.push('| --- | --- | --- | ---: | --- | --- | --- | --- |');
    for (const c of domainCases) {
      const rolesStr = c.roles.map((r) => `\`${r}\``).join(', ');
      const autoBits = [
        `\`${c.automation.level}\``,
        c.automation.unitTests.length > 0 ? `${c.automation.unitTests.length} test(s)` : '0 tests',
        c.automation.browserRequired ? 'browser' : 'headless',
      ];
      if (c.automation.visualCaseId) autoBits.push(`vis:\`${c.automation.visualCaseId}\``);
      if (c.automation.dbFixtureScenario) autoBits.push(`db:\`${c.automation.dbFixtureScenario}\``);
      if (c.automation.requiresUserApprovalOnRealBca) autoBits.push('`bca-approval-gate`');
      const lvBits = [`\`${c.lastVerified.result}\``];
      if (c.lastVerified.date) lvBits.push(c.lastVerified.date);
      if (c.lastVerified.commit) lvBits.push(`\`${c.lastVerified.commit}\``);

      lines.push(
        `| \`${escapeMdCell(c.id)}\` | **${escapeMdCell(c.severity)}** | \`${escapeMdCell(c.status)}\` | ${c.regressionCount} | ${escapeMdCell(c.title)} | ${escapeMdCell(rolesStr)} | ${escapeMdCell(autoBits.join(' · '))} | ${escapeMdCell(lvBits.join(' '))} |`,
      );
    }
    lines.push('');

    lines.push(`<details><summary>Chi tiết kịch bản & Invariants (${domainCases.length} cases)</summary>`);
    lines.push('');
    for (const c of domainCases) {
      lines.push(`#### \`${c.id}\` — ${c.title}`);
      const bcaGateBadge = c.automation.requiresUserApprovalOnRealBca
        ? ' | **BCA Gate:** `requires explicit user approval on real BCA link`'
        : '';
      lines.push(`- **Severity / Status:** \`${c.severity}\` / \`${c.status}\` | **Origin:** \`${c.origin.source}\` (${c.origin.date}, commit: \`${c.origin.commit ?? 'null'}\`) | **Safe in Prod:** \`${c.automation.safeInProd}\`${bcaGateBadge}`);
      lines.push(`- **Routes:** ${c.routes.map((r) => `\`${r}\``).join(', ')}`);
      lines.push(`- **Symptom:** ${c.symptom}`);
      lines.push(`- **Root Cause:** ${c.rootCause}`);
      if (c.preconditions.length > 0) {
        lines.push(`- **Preconditions:** ${joinClean(c.preconditions)}`);
      }
      lines.push(`- **Steps:** ${c.steps.map((s, idx) => `${idx + 1}. ${s}`).join(' ')}`);
      lines.push(`- **Expected Invariants:** ${joinClean(c.expectedInvariants)}`);
      lines.push(`- **Affected Files:** ${c.affectedFiles.map((f) => `\`${f}\``).join(', ')}`);
      if (c.automation.unitTests.length > 0) {
        lines.push(`- **Unit Tests:** ${c.automation.unitTests.map((f) => `\`${f}\``).join(', ')}`);
      }
      if (c.lastVerified.note) {
        lines.push(`- **Last Verification Note:** ${c.lastVerified.note}`);
      }
      lines.push('');
    }
    lines.push('</details>');
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function writeRenderedMarkdown(catalog, rootDir = DEFAULT_ROOT) {
  const { markdownPath } = resolvePaths(rootDir);
  const content = renderMarkdown(catalog);
  fs.mkdirSync(path.dirname(markdownPath), { recursive: true });
  fs.writeFileSync(markdownPath, content, 'utf8');
  return markdownPath;
}

export function extractModulePrefix(filePath) {
  const normalized = normalizePosix(filePath);

  const patterns = [
    /^(frontends\/front-end-vietsage\/src\/features\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/\(vietsage\)\/hotels\/\[hotelId\]\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/\(vietsage\)\/owner\/\(hotel\)\/hotels\/\[hotelId\]\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/\(vietsage\)\/owner\/\(global\)\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/\(vietsage\)\/admin\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/api\/hotel-ops\/hotels\/\[hotelId\]\/[^/]+\/)/,
    /^(frontends\/front-end-vietsage\/src\/app\/api\/admin\/hotels\/[^/]+\/)/,
    /^(services\/auth-service\/src\/modules\/[^/]+\/)/,
  ];

  for (const regex of patterns) {
    const match = normalized.match(regex);
    if (match) return match[1];
  }

  return null;
}

function runGit(args, rootDir) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function parsePorcelainStatus(output) {
  const files = [];
  for (const rawLine of output.split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const status = rawLine.slice(0, 2);
    let rel = rawLine.slice(3);
    if (status.includes('R') || status.includes('C') || rel.includes(' -> ')) {
      const parts = rel.split(' -> ');
      rel = parts[parts.length - 1];
    }
    rel = rel.replace(/^"(.*)"$/, '$1');
    const normalized = normalizePosix(rel);
    if (!normalized || normalized.endsWith('/')) continue;
    files.push(normalized);
  }
  return files;
}

export function getChangedFiles({ rootDir = DEFAULT_ROOT, includeWorkingTree = true, sinceRef = null } = {}) {
  const files = new Set();

  if (includeWorkingTree) {
    const porcelain = runGit(['status', '--porcelain'], rootDir);
    for (const f of parsePorcelainStatus(porcelain)) {
      files.add(f);
    }
    for (const diffArgs of [
      ['diff', '--name-only'],
      ['diff', '--cached', '--name-only'],
    ]) {
      const diffOut = runGit(diffArgs, rootDir);
      for (const line of diffOut.split(/\r?\n/)) {
        const cleaned = normalizePosix(line.trim());
        if (cleaned) files.add(cleaned);
      }
    }
  }

  if (sinceRef) {
    const rangeOut = runGit(['diff', '--name-only', `${sinceRef}...HEAD`], rootDir);
    for (const line of rangeOut.split(/\r?\n/)) {
      const cleaned = normalizePosix(line.trim());
      if (cleaned) files.add(cleaned);
    }
  }

  return [...files].sort();
}

export function matchChangedFilesForCase(caseEntry, changedFiles) {
  const matchesByChangedFile = new Map();
  const affectedPrefixes = new Map();
  for (const af of caseEntry.affectedFiles) {
    const prefix = extractModulePrefix(af);
    if (prefix) affectedPrefixes.set(af, prefix);
  }

  for (const cf of changedFiles) {
    if (caseEntry.affectedFiles.includes(cf)) {
      matchesByChangedFile.set(cf, { changedFile: cf, affectedFile: cf, matchType: 'exact' });
      continue;
    }
    const cfPrefix = extractModulePrefix(cf);
    if (!cfPrefix) continue;
    for (const [af, afPrefix] of affectedPrefixes.entries()) {
      if (cfPrefix === afPrefix) {
        if (!matchesByChangedFile.has(cf)) {
          matchesByChangedFile.set(cf, {
            changedFile: cf,
            affectedFile: af,
            matchType: 'module_prefix',
            prefix: cfPrefix,
          });
        }
        break;
      }
    }
  }

  return [...matchesByChangedFile.values()];
}

function parseCsv(value) {
  if (!value) return null;
  return new Set(
    String(value)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export function queryCases(catalog, options = {}, { rootDir = DEFAULT_ROOT } = {}) {
  const domains = parseCsv(options.domain);
  const roles = parseCsv(options.role);
  const priorities = options.priority
    ? new Set(
        String(options.priority)
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
      )
    : null;
  const statuses = parseCsv(options.status);
  const browserOnly = Boolean(options.browserOnly);
  const needsUnitTest = Boolean(options.needsUnitTest);
  const useChanged = Boolean(options.changed || options.since);
  const includeP0Smoke = Boolean(options.includeP0Smoke);

  const matchesStaticFilters = (c) => {
    if (domains && !domains.has(c.domain)) return false;
    if (roles && !c.roles.some((r) => roles.has(r))) return false;
    if (priorities && !priorities.has(c.severity)) return false;
    if (statuses && !statuses.has(c.status)) return false;
    if (browserOnly && !c.automation.browserRequired) return false;
    if (needsUnitTest && (c.status === 'retired' || c.automation.unitTests.length > 0)) return false;
    return true;
  };

  let changedFiles = [];
  const results = [];

  if (useChanged) {
    changedFiles = Array.isArray(options.changedFilesOverride)
      ? options.changedFilesOverride.map(normalizePosix).sort()
      : getChangedFiles({
          rootDir,
          includeWorkingTree: Boolean(options.changed),
          sinceRef: options.since ?? null,
        });

    for (const c of catalog.cases) {
      if (!matchesStaticFilters(c)) continue;
      const fileMatches = matchChangedFilesForCase(c, changedFiles);
      if (fileMatches.length > 0) {
        results.push({
          caseEntry: c,
          matchedFiles: fileMatches,
          includedByP0Smoke: false,
        });
      } else if (includeP0Smoke && c.status === 'active' && c.severity === 'P0') {
        results.push({
          caseEntry: c,
          matchedFiles: [],
          includedByP0Smoke: true,
        });
      }
    }
  } else {
    for (const c of catalog.cases) {
      if (!matchesStaticFilters(c)) continue;
      results.push({
        caseEntry: c,
        matchedFiles: [],
        includedByP0Smoke: false,
      });
    }
  }

  const domainRank = new Map(Object.keys(catalog.domains).map((k, idx) => [k, idx]));
  results.sort((a, b) => {
    if (useChanged) {
      const aExact = a.matchedFiles.some((m) => m.matchType === 'exact') ? 0 : a.matchedFiles.length > 0 ? 1 : 2;
      const bExact = b.matchedFiles.some((m) => m.matchType === 'exact') ? 0 : b.matchedFiles.length > 0 ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
    }
    const sevDiff = (SEVERITY_ORDER[a.caseEntry.severity] ?? 9) - (SEVERITY_ORDER[b.caseEntry.severity] ?? 9);
    if (sevDiff !== 0) return sevDiff;
    const domDiff = (domainRank.get(a.caseEntry.domain) ?? 99) - (domainRank.get(b.caseEntry.domain) ?? 99);
    if (domDiff !== 0) return domDiff;
    return a.caseEntry.id.localeCompare(b.caseEntry.id);
  });

  return { changedFiles, useChanged, results };
}

export function sortCatalogCases(catalog) {
  const domainRank = new Map(Object.keys(catalog.domains).map((k, idx) => [k, idx]));
  catalog.cases.sort((a, b) => {
    const domDiff = (domainRank.get(a.domain) ?? 99) - (domainRank.get(b.domain) ?? 99);
    if (domDiff !== 0) return domDiff;
    const statusDiff =
      (a.status === 'known_open_audit' ? 1 : 0) - (b.status === 'known_open_audit' ? 1 : 0);
    if (statusDiff !== 0) return statusDiff;
    return a.id.localeCompare(b.id);
  });
}

export function addCases(incomingPayload, { rootDir = DEFAULT_ROOT } = {}) {
  const catalog = loadCatalog(rootDir);
  const items = Array.isArray(incomingPayload) ? incomingPayload : [incomingPayload];
  if (items.length === 0) {
    throw new Error('Input payload contains no regression cases to add.');
  }

  const domainKeys = new Set(Object.keys(catalog.domains));
  const visualCases = loadVisualCaseIds(rootDir);
  const existingIds = new Set(catalog.cases.map((c) => c.id));
  const incomingIds = new Set();
  const errors = [];

  items.forEach((entry, idx) => {
    const label = isNonEmptyString(entry?.id) ? entry.id : `input[${idx}]`;
    if (isNonEmptyString(entry?.id)) {
      if (existingIds.has(entry.id)) {
        errors.push(`${label}: duplicate case id already exists in catalog`);
      }
      if (incomingIds.has(entry.id)) {
        errors.push(`${label}: duplicate case id within input payload`);
      }
      incomingIds.add(entry.id);
    }
    errors.push(...validateCaseEntry(entry, { domainKeys, rootDir, visualCases, label }));
  });

  if (errors.length > 0) {
    const err = new Error(`Validation failed:\n- ${errors.join('\n- ')}`);
    err.validationErrors = errors;
    throw err;
  }

  catalog.cases.push(...items);
  sortCatalogCases(catalog);
  catalog.updatedAt = todayIsoDate();

  saveCatalog(catalog, rootDir);
  writeRenderedMarkdown(catalog, rootDir);
  return { addedIds: items.map((i) => i.id), total: catalog.cases.length };
}

function detectHeadShortSha(rootDir) {
  try {
    const sha = runGit(['rev-parse', '--short', 'HEAD'], rootDir).trim();
    return sha || null;
  } catch {
    return null;
  }
}

export function verifyCase({ id, result, commit = undefined, note = undefined }, { rootDir = DEFAULT_ROOT } = {}) {
  if (!isNonEmptyString(id)) {
    throw new Error('Missing required --id <ID>');
  }
  if (!VALID_VERIFY_RESULTS.includes(result)) {
    throw new Error(
      `Invalid --result ${JSON.stringify(result)}; expected one of: ${VALID_VERIFY_RESULTS.join(', ')}`,
    );
  }

  const catalog = loadCatalog(rootDir);
  const target = catalog.cases.find((c) => c.id === id);
  if (!target) {
    throw new Error(`Case ID not found: ${id}`);
  }

  const resolvedCommit =
    commit !== undefined ? (commit === 'null' ? null : String(commit)) : detectHeadShortSha(rootDir);
  const today = todayIsoDate();

  const nextVerified = {
    date: today,
    commit: resolvedCommit,
    result,
  };
  if (note !== undefined && String(note).trim().length > 0) {
    nextVerified.note = String(note).trim();
  }

  target.lastVerified = nextVerified;
  catalog.updatedAt = today;

  saveCatalog(catalog, rootDir);
  writeRenderedMarkdown(catalog, rootDir);
  return target;
}

function formatSummaryText(stats) {
  const lines = [];
  lines.push(`VietSage Regression Catalog Summary (updated ${stats.updatedAt})`);
  lines.push('='.repeat(64));
  lines.push(`Total cases: ${stats.total} (non-retired: ${stats.nonRetiredCount})`);
  lines.push(
    `By status  : active=${stats.byStatus.active}, open_bug=${stats.byStatus.open_bug}, known_open_audit=${stats.byStatus.known_open_audit}, retired=${stats.byStatus.retired}`,
  );
  lines.push(`By severity: P0=${stats.bySeverity.P0}, P1=${stats.bySeverity.P1}, P2=${stats.bySeverity.P2}`);
  lines.push(
    `Unit tests : ${stats.nonRetiredWithUnitTests}/${stats.nonRetiredCount} (${stats.unitCoveragePct}%) | browserRequired=${stats.browserRequiredCount} | visualLinked=${stats.visualLinkedCount}`,
  );
  lines.push('');
  lines.push('By domain:');
  for (const [key, info] of Object.entries(stats.byDomain)) {
    lines.push(
      `  - ${key.padEnd(16)} total=${String(info.total).padStart(2)} (P0=${info.P0}, P1=${info.P1}, P2=${info.P2}) unit=${info.unitCovered}/${info.total} open=${info.openIssues} | ${info.label}`,
    );
  }
  lines.push('');
  lines.push(`P0 cases without unit tests (${stats.p0WithoutUnitTests.length}):`);
  if (stats.p0WithoutUnitTests.length === 0) {
    lines.push('  - None');
  } else {
    for (const c of stats.p0WithoutUnitTests) {
      lines.push(`  - [${c.status}] ${c.id}: ${c.title}`);
    }
  }
  lines.push('');
  lines.push(`Repeated regressions (regressionCount >= 2) (${stats.repeatedRegressions.length}):`);
  if (stats.repeatedRegressions.length === 0) {
    lines.push('  - None');
  } else {
    for (const c of stats.repeatedRegressions) {
      lines.push(`  - [x${c.regressionCount} ${c.severity}] ${c.id}: ${c.title}`);
    }
  }
  lines.push('');
  lines.push(`Open bugs (${stats.openBugs.length}) & known open audits (${stats.knownOpenAudits.length}):`);
  for (const c of [...stats.openBugs, ...stats.knownOpenAudits]) {
    lines.push(`  - [${c.status} ${c.severity}] ${c.id}: ${c.title} (last=${c.lastVerified.result})`);
  }
  return `${lines.join('\n')}\n`;
}

function formatQueryText(queryResult) {
  const { changedFiles, useChanged, results } = queryResult;
  const lines = [];

  if (useChanged) {
    lines.push(`## Changed Files Detected (${changedFiles.length})`);
    if (changedFiles.length === 0) {
      lines.push('- (none)');
    } else {
      for (const f of changedFiles) {
        lines.push(`- \`${f}\``);
      }
    }
    lines.push('');
  }

  lines.push(`## Matched Regression Cases (${results.length})`);
  if (results.length === 0) {
    lines.push('- No matching regression cases.');
    return `${lines.join('\n')}\n`;
  }

  for (const item of results) {
    const c = item.caseEntry;
    const tags = [c.severity, c.status, c.domain];
    if (c.automation.browserRequired) tags.push('browser');
    if (c.automation.visualCaseId) tags.push(`visual:${c.automation.visualCaseId}`);
    if (c.automation.requiresUserApprovalOnRealBca) tags.push('GATE:BCA-APPROVAL-IF-REAL-URL');
    if (item.includedByP0Smoke) tags.push('P0-smoke');

    lines.push(`- [ ] **${c.id}** [${tags.join(' | ')}] — ${c.title}`);
    if (c.automation.requiresUserApprovalOnRealBca) {
      lines.push('  - ⚠ BCA Approval Gate: Nếu dự án đang dùng link BCA thật (khác https://api-kbtt.ai-vlab.com), BẮT BUỘC phải có sự cho phép rõ ràng của người dùng trước khi thực thi (mặc định báo BLOCKED và hỏi duyệt).');
    }
    if (item.matchedFiles.length > 0) {
      const matchSummary = item.matchedFiles
        .map((m) =>
          m.matchType === 'exact'
            ? `exact:\`${m.changedFile}\``
            : `module(${m.prefix}):\`${m.changedFile}\``,
        )
        .join(', ');
      lines.push(`  - Matched: ${matchSummary}`);
    }
    lines.push(`  - Roles: ${c.roles.join(', ')} | Routes: ${c.routes.join(', ')}`);
    if (c.automation.unitTests.length > 0) {
      lines.push(`  - Unit tests: ${c.automation.unitTests.join(', ')}`);
    } else {
      lines.push('  - Unit tests: (none)');
    }
    lines.push(`  - Invariants: ${joinClean(c.expectedInvariants)}`);
  }

  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      const key = token.slice(2, eqIdx);
      flags[key] = token.slice(eqIdx + 1);
      continue;
    }
    const key = token.slice(2);
    const booleanFlags = new Set([
      'check-md',
      'browser-only',
      'needs-unit-test',
      'changed',
      'include-p0-smoke',
      'json',
      'stdin',
      'help',
    ]);
    if (booleanFlags.has(key)) {
      flags[key] = true;
    } else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Flag --${key} requires a value`);
      }
      flags[key] = next;
      i += 1;
    }
  }

  return { command: positionals[0] ?? 'help', positionals, flags };
}

function printHelp() {
  return [
    'VietSage Regression Catalog CLI',
    '',
    'Usage: node scripts/regression-catalog.mjs <command> [options]',
    '',
    'Commands:',
    '  validate [--check-md]                    Validate JSON schema, paths, visualCaseIds, and Markdown sync',
    '  render                                   Regenerate docs/testing/REGRESSION_CATALOG.md from JSON',
    '  query [filters]                          Query regression cases',
    '    --domain <csv>                         Filter by domain keys',
    '    --role <csv>                           Filter by role codes',
    '    --priority <csv>                       Filter by severities (e.g. P0,P1)',
    '    --status <csv>                         Filter by statuses (active,open_bug,known_open_audit,retired)',
    '    --browser-only                         Only cases with automation.browserRequired = true',
    '    --needs-unit-test                      Non-retired cases with no unit tests',
    '    --changed                              Match uncommitted git working tree changes',
    '    --since <git-ref>                      Match git diff --name-only <ref>...HEAD',
    '    --include-p0-smoke                     With --changed/--since, also include active P0 smoke cases',
    '    --json                                 Output machine-readable JSON array',
    '  summary                                  Show totals, coverage %, P0 gaps, repeated & open issues',
    '  add (--file <path> | --stdin)            Validate & append case(s), update updatedAt, auto-render',
    '  verify --id <ID> --result <res> [--commit <sha>] [--note <text>]',
    '                                           Update lastVerified, update updatedAt, auto-render',
    '',
    'Global options:',
    '  --root <dir>                             Override repository root (or env REGRESSION_CATALOG_ROOT)',
    '',
  ].join('\n');
}

export function runCli(argv, io = {}) {
  const stdout = io.stdout ?? ((msg) => process.stdout.write(msg));
  const stderr = io.stderr ?? ((msg) => process.stderr.write(msg));
  const readStdin = io.readStdin ?? (() => fs.readFileSync(0, 'utf8'));

  try {
    const { command, flags } = parseArgs(argv);
    const rootDir = flags.root ?? process.env.REGRESSION_CATALOG_ROOT ?? DEFAULT_ROOT;

    if (command === 'help' || flags.help) {
      stdout(printHelp());
      return 0;
    }

    if (command === 'validate') {
      const catalog = loadCatalog(rootDir);
      const res = validateCatalog(catalog, { rootDir, checkMd: Boolean(flags['check-md']) });
      if (!res.valid) {
        stderr(`Regression catalog validation FAILED (${res.errors.length} error(s)):\n`);
        for (const err of res.errors) {
          stderr(`  - ${err}\n`);
        }
        return 1;
      }
      stdout(
        `Regression catalog OK: ${catalog.cases.length} cases validated${flags['check-md'] ? ' (Markdown in sync)' : ''}.\n`,
      );
      return 0;
    }

    if (command === 'render') {
      const catalog = loadCatalog(rootDir);
      const res = validateCatalog(catalog, { rootDir, checkMd: false });
      if (!res.valid) {
        stderr(`Cannot render invalid catalog (${res.errors.length} error(s)):\n`);
        for (const err of res.errors) {
          stderr(`  - ${err}\n`);
        }
        return 1;
      }
      const outPath = writeRenderedMarkdown(catalog, rootDir);
      stdout(`Rendered ${catalog.cases.length} cases to ${outPath}\n`);
      return 0;
    }

    if (command === 'summary') {
      const catalog = loadCatalog(rootDir);
      const stats = buildSummary(catalog);
      if (flags.json) {
        stdout(`${JSON.stringify(stats, null, 2)}\n`);
      } else {
        stdout(formatSummaryText(stats));
      }
      return 0;
    }

    if (command === 'query') {
      const catalog = loadCatalog(rootDir);
      const q = queryCases(
        catalog,
        {
          domain: flags.domain,
          role: flags.role,
          priority: flags.priority,
          status: flags.status,
          browserOnly: Boolean(flags['browser-only']),
          needsUnitTest: Boolean(flags['needs-unit-test']),
          changed: Boolean(flags.changed),
          since: flags.since ?? null,
          includeP0Smoke: Boolean(flags['include-p0-smoke']),
        },
        { rootDir },
      );

      if (flags.json) {
        const jsonOut = q.results.map((item) => {
          if (!q.useChanged) return item.caseEntry;
          return {
            ...item.caseEntry,
            matchedFiles: item.matchedFiles,
            includedByP0Smoke: item.includedByP0Smoke,
          };
        });
        stdout(`${JSON.stringify(jsonOut, null, 2)}\n`);
      } else {
        stdout(formatQueryText(q));
      }
      return 0;
    }

    if (command === 'add') {
      if (!flags.file && !flags.stdin) {
        throw new Error('add requires --file <path> or --stdin');
      }
      const raw = flags.stdin ? readStdin() : fs.readFileSync(path.resolve(flags.file), 'utf8');
      const parsed = JSON.parse(raw);
      const res = addCases(parsed, { rootDir });
      stdout(`Added ${res.addedIds.join(', ')} (total cases: ${res.total}) and updated ${MARKDOWN_REL_PATH}.\n`);
      return 0;
    }

    if (command === 'verify') {
      const updated = verifyCase(
        {
          id: flags.id,
          result: flags.result,
          commit: flags.commit,
          note: flags.note,
        },
        { rootDir },
      );
      stdout(
        `Verified ${updated.id}: result=${updated.lastVerified.result}, date=${updated.lastVerified.date}, commit=${updated.lastVerified.commit ?? 'null'} (rendered ${MARKDOWN_REL_PATH}).\n`,
      );
      return 0;
    }

    stderr(`Unknown command: ${command}\n\n${printHelp()}`);
    return 1;
  } catch (error) {
    stderr(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exitCode = runCli(process.argv.slice(2));
}
