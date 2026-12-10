import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  CATALOG_REL_PATH,
  MARKDOWN_REL_PATH,
  VISUAL_CASES_REL_PATH,
  addCases,
  buildSummary,
  extractModulePrefix,
  loadCatalog,
  queryCases,
  renderMarkdown,
  runCli,
  validateCatalog,
  verifyCase,
  writeRenderedMarkdown,
} from './regression-catalog.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'scripts', 'regression-catalog.mjs');

function writeRel(rootDir, relPath, content) {
  const full = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function createSampleCatalog() {
  return {
    version: 1,
    updatedAt: '2026-12-01',
    domains: {
      checkout: 'Check-out & Công nợ',
      rooms_booking: 'Sơ đồ phòng & Đặt trước',
      auth_visual: 'Đăng nhập & Visual',
    },
    cases: [
      {
        id: 'REG-CHK-001',
        title: 'Check-out nhanh mặc định Đang dọn',
        domain: 'checkout',
        severity: 'P0',
        status: 'active',
        regressionCount: 2,
        origin: { date: '2026-12-01', source: 'conversation:demo1', commit: 'abc12345' },
        roles: ['TENANT_OWNER', 'HOTEL_FRONTDESK'],
        routes: ['/hotels/{hotelId}/rooms', '/hotels/{hotelId}/billing'],
        affectedFiles: [
          'frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx',
        ],
        symptom: 'Phòng nhảy thẳng về READY.',
        rootCause: 'autoMarkReady mặc định true.',
        preconditions: ['Có phòng OCCUPIED.'],
        steps: ['Mở Check-out nhanh và xác nhận.'],
        expectedInvariants: ['Phòng chuyển sang PROCESSING.'],
        automation: {
          level: 'unit',
          unitTests: ['services/auth-service/src/modules/billing/tests/billing.spec.ts'],
          browserRequired: true,
          visualCaseId: 'CHECKOUT_PREPAID',
          dbFixtureScenario: 'checkout_unpaid_debt',
          safeInProd: false,
        },
        lastVerified: { date: '2026-12-01', commit: 'abc12345', result: 'pass' },
      },
      {
        id: 'REG-RM-001',
        title: 'Trạng thái ở trên 1 ngày tính theo thời lượng thực tế',
        domain: 'rooms_booking',
        severity: 'P0',
        status: 'active',
        regressionCount: 1,
        origin: { date: '2026-12-01', source: 'conversation:demo2', commit: 'def67890' },
        roles: ['HOTEL_FRONTDESK'],
        routes: ['/hotels/{hotelId}/rooms'],
        affectedFiles: [
          'frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx',
        ],
        symptom: 'Nhảy sai sau 00:00.',
        rootCause: 'Tính theo ngày lịch.',
        preconditions: ['Có phòng check-in dưới 24h.'],
        steps: ['Mở sơ đồ phòng.'],
        expectedInvariants: ['Không gắn occupied_long khi chưa đủ 24h.'],
        automation: {
          level: 'none',
          unitTests: [],
          browserRequired: true,
          visualCaseId: null,
          dbFixtureScenario: null,
          safeInProd: true,
        },
        lastVerified: { date: '2026-12-01', commit: 'def67890', result: 'unverified_in_browser' },
      },
      {
        id: 'REG-RM-002',
        title: 'Housekeeping badge tất cả bị lệch',
        domain: 'rooms_booking',
        severity: 'P2',
        status: 'open_bug',
        regressionCount: 1,
        origin: { date: '2026-12-01', source: 'conversation:demo3', commit: null },
        roles: ['HOTEL_HOUSEKEEPING'],
        routes: ['/hotels/{hotelId}/rooms'],
        affectedFiles: [
          'frontends/front-end-vietsage/src/features/housekeeping/components/housekeeping-workspace.tsx',
        ],
        symptom: 'Badge hiện 3 thay vì 25.',
        rootCause: 'Đọc length của tập đã lọc.',
        preconditions: ['Đăng nhập buồng phòng.'],
        steps: ['Vào /rooms?status=processing.'],
        expectedInvariants: ['Badge Tất cả luôn hiện 25.'],
        automation: {
          level: 'none',
          unitTests: [],
          browserRequired: true,
          visualCaseId: null,
          dbFixtureScenario: null,
          safeInProd: true,
        },
        lastVerified: { date: '2026-12-01', commit: null, result: 'fail' },
      },
      {
        id: 'REG-VIS-001',
        title: 'Phiên hợp lệ mở dashboard chủ khách sạn',
        domain: 'auth_visual',
        severity: 'P1',
        status: 'known_open_audit',
        regressionCount: 0,
        origin: { date: '2026-10-23', source: 'audit:demo-audit.md', commit: null },
        roles: ['TENANT_OWNER'],
        routes: ['/owner/dashboard'],
        affectedFiles: ['frontends/front-end-vietsage/src/proxy.ts'],
        symptom: 'Redirect sai.',
        rootCause: 'Thiếu guard.',
        preconditions: ['Phiên owner hợp lệ.'],
        steps: ['Mở /owner/dashboard.'],
        expectedInvariants: ['Trả HTTP 200.'],
        automation: {
          level: 'e2e',
          unitTests: ['frontends/front-end-vietsage/src/proxy.test.mjs'],
          browserRequired: false,
          visualCaseId: 'AUTH_VALID',
          dbFixtureScenario: null,
          safeInProd: true,
        },
        lastVerified: { date: '2026-10-23', commit: null, result: 'gap' },
      },
    ],
  };
}

function createTempWorkspace({ initGit = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsage-reg-catalog-'));
  const catalog = createSampleCatalog();

  writeRel(
    dir,
    VISUAL_CASES_REL_PATH,
    JSON.stringify({ version: 1, cases: [{ id: 'AUTH_VALID' }, { id: 'CHECKOUT_PREPAID' }] }, null, 2),
  );
  writeRel(dir, CATALOG_REL_PATH, `${JSON.stringify(catalog, null, 2)}\n`);

  const filesToTouch = new Set();
  for (const c of catalog.cases) {
    for (const f of c.affectedFiles) filesToTouch.add(f);
    for (const t of c.automation.unitTests) filesToTouch.add(t);
  }
  filesToTouch.add('frontends/front-end-vietsage/src/features/hotel-ops/components/sibling-panel.tsx');
  filesToTouch.add('services/auth-service/src/modules/billing/application/billing.service.ts');

  for (const rel of filesToTouch) {
    writeRel(dir, rel, `// stub ${rel}\n`);
  }

  writeRenderedMarkdown(catalog, dir);

  if (initGit) {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@vietsage.local'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'VietSage Test'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'initial fixture'], { cwd: dir, stdio: 'ignore' });
  }

  return dir;
}

function captureCli(args, extraIo = {}) {
  let out = '';
  let err = '';
  const code = runCli(args, {
    stdout: (s) => {
      out += s;
    },
    stderr: (s) => {
      err += s;
    },
    ...extraIo,
  });
  return { code, out, err };
}

test('real repository catalog validates cleanly with --check-md and includes all 40 cases', () => {
  const catalog = loadCatalog(REPO_ROOT);
  assert.equal(catalog.version, 1);
  assert.equal(catalog.cases.length, 40);

  const result = validateCatalog(catalog, { rootDir: REPO_ROOT, checkMd: true });
  assert.equal(result.valid, true, `Validation errors: ${result.errors.join('; ')}`);
});

test('validate catches duplicate IDs, missing files, invalid visualCaseId, bad enums, and stale Markdown', () => {
  const dir = createTempWorkspace();
  try {
    const clean = loadCatalog(dir);
    assert.equal(validateCatalog(clean, { rootDir: dir, checkMd: true }).valid, true);

    // Stale markdown check fails
    writeRel(dir, MARKDOWN_REL_PATH, '# Stale markdown\n');
    const staleRes = validateCatalog(clean, { rootDir: dir, checkMd: true });
    assert.equal(staleRes.valid, false);
    assert.match(staleRes.errors.join('\n'), /out of date/i);

    // Re-render fixes markdown check
    const renderRun = captureCli(['render', '--root', dir]);
    assert.equal(renderRun.code, 0);
    assert.equal(validateCatalog(clean, { rootDir: dir, checkMd: true }).valid, true);

    // Broken fields
    const broken = structuredClone(clean);
    broken.cases[0].severity = 'P9';
    broken.cases[0].affectedFiles.push('frontends/nonexistent/file.tsx');
    broken.cases[0].automation.unitTests.push('services/nonexistent/test.spec.ts');
    broken.cases[0].automation.visualCaseId = 'UNKNOWN_VISUAL_ID';
    broken.cases[1].id = broken.cases[0].id; // duplicate id
    broken.cases[2].roles.push('INVALID_ROLE');
    broken.cases[2].domain = 'unknown_domain';

    const brokenRes = validateCatalog(broken, { rootDir: dir, checkMd: false });
    assert.equal(brokenRes.valid, false);
    const joined = brokenRes.errors.join('\n');
    assert.match(joined, /duplicate case id/i);
    assert.match(joined, /invalid "severity"/i);
    assert.match(joined, /affectedFiles path does not exist/i);
    assert.match(joined, /unitTests path does not exist/i);
    assert.match(joined, /UNKNOWN_VISUAL_ID/);
    assert.match(joined, /invalid role/i);
    assert.match(joined, /invalid "domain"/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('render is deterministic and includes banner, summary, open issues, CLI commands, and domains', () => {
  const dir = createTempWorkspace();
  try {
    const catalog = loadCatalog(dir);
    const md1 = renderMarkdown(catalog);
    const md2 = renderMarkdown(catalog);
    assert.equal(md1, md2);
    assert.match(md1, /^<!-- AUTO-GENERATED FROM docs\/testing\/regression-catalog\.json/);
    assert.match(md1, /## Summary/);
    assert.match(md1, /## Open Bugs & Known Audit Gaps/);
    assert.match(md1, /## CLI Quick Commands/);
    assert.match(md1, /REG-CHK-001/);
    assert.match(md1, /REG-RM-002/);
    assert.match(md1, /REG-VIS-001/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('summary computes status/severity/domain totals, unit coverage %, P0 gaps, repeated & open items', () => {
  const dir = createTempWorkspace();
  try {
    const catalog = loadCatalog(dir);
    const stats = buildSummary(catalog);
    assert.equal(stats.total, 4);
    assert.equal(stats.byStatus.active, 2);
    assert.equal(stats.byStatus.open_bug, 1);
    assert.equal(stats.byStatus.known_open_audit, 1);
    assert.equal(stats.bySeverity.P0, 2);
    assert.equal(stats.nonRetiredWithUnitTests, 2);
    assert.equal(stats.unitCoveragePct, 50);
    assert.deepEqual(
      stats.p0WithoutUnitTests.map((c) => c.id),
      ['REG-RM-001'],
    );
    assert.deepEqual(
      stats.repeatedRegressions.map((c) => c.id),
      ['REG-CHK-001'],
    );
    assert.deepEqual(
      stats.openBugs.map((c) => c.id),
      ['REG-RM-002'],
    );
    assert.deepEqual(
      stats.knownOpenAudits.map((c) => c.id),
      ['REG-VIS-001'],
    );

    const cliRes = captureCli(['summary', '--root', dir]);
    assert.equal(cliRes.code, 0);
    assert.match(cliRes.out, /Unit tests : 2\/4 \(50%\)/);
    assert.match(cliRes.out, /REG-RM-001/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('query filters by domain, role, priority, status, browser-only, needs-unit-test, and json output', () => {
  const dir = createTempWorkspace();
  try {
    const catalog = loadCatalog(dir);

    const byDomain = queryCases(catalog, { domain: 'checkout' }, { rootDir: dir });
    assert.deepEqual(
      byDomain.results.map((r) => r.caseEntry.id),
      ['REG-CHK-001'],
    );

    const byRole = queryCases(catalog, { role: 'HOTEL_HOUSEKEEPING' }, { rootDir: dir });
    assert.deepEqual(
      byRole.results.map((r) => r.caseEntry.id),
      ['REG-RM-002'],
    );

    const byPriority = queryCases(catalog, { priority: 'P0' }, { rootDir: dir });
    assert.deepEqual(
      byPriority.results.map((r) => r.caseEntry.id),
      ['REG-CHK-001', 'REG-RM-001'],
    );

    const byStatus = queryCases(catalog, { status: 'open_bug,known_open_audit' }, { rootDir: dir });
    assert.deepEqual(
      byStatus.results.map((r) => r.caseEntry.id),
      ['REG-VIS-001', 'REG-RM-002'],
    );

    const browserOnly = queryCases(catalog, { browserOnly: true }, { rootDir: dir });
    assert.equal(browserOnly.results.length, 3);
    assert.ok(!browserOnly.results.some((r) => r.caseEntry.id === 'REG-VIS-001'));

    const needsTests = queryCases(catalog, { needsUnitTest: true }, { rootDir: dir });
    assert.deepEqual(
      needsTests.results.map((r) => r.caseEntry.id),
      ['REG-RM-001', 'REG-RM-002'],
    );

    const jsonCli = captureCli(['query', '--needs-unit-test', '--json', '--root', dir]);
    assert.equal(jsonCli.code, 0);
    const parsed = JSON.parse(jsonCli.out);
    assert.equal(Array.isArray(parsed), true);
    assert.deepEqual(
      parsed.map((c) => c.id),
      ['REG-RM-001', 'REG-RM-002'],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('query --changed, --since, and --include-p0-smoke detect exact and module-prefix matches in git repo', () => {
  const dir = createTempWorkspace({ initGit: true });
  try {
    const baseSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

    // Commit a change to a sibling file in hotel-ops feature folder (module prefix match for REG-CHK-001)
    writeRel(
      dir,
      'frontends/front-end-vietsage/src/features/hotel-ops/components/sibling-panel.tsx',
      '// updated sibling\n',
    );
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'touch sibling hotel-ops file'], { cwd: dir, stdio: 'ignore' });

    // Query --since baseSha should match REG-CHK-001 via module_prefix
    const sinceRes = captureCli(['query', '--since', baseSha, '--json', '--root', dir]);
    assert.equal(sinceRes.code, 0);
    const sinceCases = JSON.parse(sinceRes.out);
    assert.deepEqual(
      sinceCases.map((c) => c.id),
      ['REG-CHK-001'],
    );
    assert.equal(sinceCases[0].matchedFiles[0].matchType, 'module_prefix');

    // Now make an unstaged edit to exact affected file of REG-RM-002 and an untracked backups dir
    writeRel(
      dir,
      'frontends/front-end-vietsage/src/features/housekeeping/components/housekeeping-workspace.tsx',
      '// dirty edit\n',
    );
    writeRel(dir, 'backups/dump.sql', '-- ignored dir\n');

    // --changed alone matches REG-RM-002 (exact)
    const changedRes = captureCli(['query', '--changed', '--json', '--root', dir]);
    assert.equal(changedRes.code, 0);
    const changedCases = JSON.parse(changedRes.out);
    assert.deepEqual(
      changedCases.map((c) => c.id),
      ['REG-RM-002'],
    );
    assert.equal(changedCases[0].matchedFiles[0].matchType, 'exact');

    // --changed --include-p0-smoke also adds active P0 smoke cases (REG-CHK-001, REG-RM-001)
    const smokeRes = captureCli(['query', '--changed', '--include-p0-smoke', '--json', '--root', dir]);
    assert.equal(smokeRes.code, 0);
    const smokeCases = JSON.parse(smokeRes.out);
    assert.deepEqual(
      smokeCases.map((c) => c.id),
      ['REG-RM-002', 'REG-CHK-001', 'REG-RM-001'],
    );
    assert.equal(smokeCases[0].includedByP0Smoke, false);
    assert.equal(smokeCases[1].includedByP0Smoke, true);
    assert.equal(smokeCases[2].includedByP0Smoke, true);

    // Text output prints matched files cleanly
    const textRes = captureCli(['query', '--changed', '--root', dir]);
    assert.equal(textRes.code, 0);
    assert.match(textRes.out, /## Changed Files Detected/);
    assert.match(textRes.out, /housekeeping-workspace\.tsx/);
    assert.match(textRes.out, /Matched: exact:/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('add validates, rejects duplicates, appends sorted, updates updatedAt, and auto-renders Markdown', () => {
  const dir = createTempWorkspace();
  try {
    const newEntry = {
      id: 'REG-CHK-002',
      title: 'Khách chưa trả tiền ghi nhận công nợ 200',
      domain: 'checkout',
      severity: 'P0',
      status: 'active',
      regressionCount: 1,
      origin: { date: '2026-12-10', source: 'conversation:new', commit: '11223344' },
      roles: ['TENANT_OWNER'],
      routes: ['/hotels/{hotelId}/billing'],
      affectedFiles: ['services/auth-service/src/modules/billing/application/billing.service.ts'],
      symptom: 'Lỗi 500 khi ghi công nợ.',
      rootCause: 'Sai cột DB.',
      preconditions: ['Phòng OCCUPIED.'],
      steps: ['Chọn chưa trả tiền và xác nhận.'],
      expectedInvariants: ['Trả HTTP 200 và tạo công nợ sạch.'],
      automation: {
        level: 'unit',
        unitTests: ['services/auth-service/src/modules/billing/tests/billing.spec.ts'],
        browserRequired: true,
        visualCaseId: null,
        dbFixtureScenario: 'checkout_unpaid_debt',
        safeInProd: false,
      },
      lastVerified: { date: '2026-12-10', commit: '11223344', result: 'pass' },
    };

    // Add via --stdin
    const addRun = captureCli(['add', '--stdin', '--root', dir], {
      readStdin: () => JSON.stringify(newEntry),
    });
    assert.equal(addRun.code, 0, addRun.err);
    assert.match(addRun.out, /Added REG-CHK-002/);

    // Verify sorted order (REG-CHK-002 sits right after REG-CHK-001 inside checkout domain) and MD synced
    const updated = loadCatalog(dir);
    assert.deepEqual(
      updated.cases.map((c) => c.id),
      ['REG-CHK-001', 'REG-CHK-002', 'REG-RM-001', 'REG-RM-002', 'REG-VIS-001'],
    );
    assert.equal(validateCatalog(updated, { rootDir: dir, checkMd: true }).valid, true);

    // Duplicate ID must be rejected
    const dupFile = path.join(dir, 'dup.json');
    fs.writeFileSync(dupFile, JSON.stringify(newEntry), 'utf8');
    const dupRun = captureCli(['add', '--file', dupFile, '--root', dir]);
    assert.equal(dupRun.code, 1);
    assert.match(dupRun.err, /duplicate case id/i);

    // Direct API rejects missing file path without mutating catalog
    const badPathEntry = structuredClone(newEntry);
    badPathEntry.id = 'REG-CHK-099';
    badPathEntry.affectedFiles = ['does/not/exist.ts'];
    assert.throws(() => addCases(badPathEntry, { rootDir: dir }), /does not exist/i);
    assert.equal(loadCatalog(dir).cases.length, 5);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verify updates lastVerified, auto-detects HEAD short SHA, supports --note, and re-renders Markdown', () => {
  const dir = createTempWorkspace({ initGit: true });
  try {
    const headSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();

    // Auto-detect commit SHA + note
    const verifyRun = captureCli([
      'verify',
      '--id',
      'REG-RM-001',
      '--result',
      'pass',
      '--note',
      'Verified in browser on Chrome 131',
      '--root',
      dir,
    ]);
    assert.equal(verifyRun.code, 0, verifyRun.err);

    const updated = loadCatalog(dir);
    const entry = updated.cases.find((c) => c.id === 'REG-RM-001');
    assert.equal(entry.lastVerified.result, 'pass');
    assert.equal(entry.lastVerified.commit, headSha);
    assert.equal(entry.lastVerified.note, 'Verified in browser on Chrome 131');
    assert.equal(validateCatalog(updated, { rootDir: dir, checkMd: true }).valid, true);

    // Explicit commit override via helper
    const explicit = verifyCase(
      { id: 'REG-RM-002', result: 'blocked', commit: 'deadbeef' },
      { rootDir: dir },
    );
    assert.equal(explicit.lastVerified.commit, 'deadbeef');
    assert.equal(explicit.lastVerified.result, 'blocked');
    assert.equal(explicit.lastVerified.note, undefined);

    // Unknown ID fails cleanly
    const badIdRun = captureCli(['verify', '--id', 'REG-NOPE-999', '--result', 'pass', '--root', dir]);
    assert.equal(badIdRun.code, 1);
    assert.match(badIdRun.err, /not found/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('extractModulePrefix scopes frontend features, app routes, and backend modules accurately', () => {
  assert.equal(
    extractModulePrefix('frontends/front-end-vietsage/src/features/hotel-ops/components/foo.tsx'),
    'frontends/front-end-vietsage/src/features/hotel-ops/',
  );
  assert.equal(
    extractModulePrefix('frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/page.tsx'),
    'frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/',
  );
  assert.equal(
    extractModulePrefix('services/auth-service/src/modules/billing/application/billing.service.ts'),
    'services/auth-service/src/modules/billing/',
  );
  assert.equal(extractModulePrefix('services/auth-service/prisma/schema.prisma'), null);
});

test('CLI subprocess exits 0 on valid temp catalog and 1 on invalid command/catalog', () => {
  const dir = createTempWorkspace();
  try {
    const out = execFileSync(process.execPath, [CLI_PATH, 'validate', '--check-md', '--root', dir], {
      encoding: 'utf8',
    });
    assert.match(out, /Regression catalog OK: 4 cases validated \(Markdown in sync\)/);

    let failedCode = 0;
    try {
      execFileSync(process.execPath, [CLI_PATH, 'unknown-cmd', '--root', dir], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      failedCode = err.status;
    }
    assert.equal(failedCode, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BCA real-origin approval gate validates boolean flag and surfaces explicit warnings in query & render', () => {
  const realCatalog = loadCatalog(REPO_ROOT);
  const bcaCases = realCatalog.cases.filter((c) => c.automation.requiresUserApprovalOnRealBca === true);
  assert.deepEqual(
    bcaCases.map((c) => c.id),
    ['REG-KBTT-001', 'REG-KBTT-002'],
  );

  const queryOut = captureCli(['query', '--domain', 'kbtt_mobile', '--root', REPO_ROOT]);
  assert.equal(queryOut.code, 0);
  assert.match(queryOut.out, /GATE:BCA-APPROVAL-IF-REAL-URL/);
  assert.match(queryOut.out, /BCA Approval Gate:/);

  const md = renderMarkdown(realCatalog);
  assert.match(md, /`bca-approval-gate`/);
  assert.match(md, /requires explicit user approval on real BCA link/);

  const dir = createTempWorkspace();
  try {
    const broken = loadCatalog(dir);
    broken.cases[0].automation.requiresUserApprovalOnRealBca = 'yes';
    const res = validateCatalog(broken, { rootDir: dir });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('requiresUserApprovalOnRealBca')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
