const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

// Mount the actual page, with only its Tauri transport replaced. Keep the fixture
// data and filtering on the backend side so pagination exercises real queries.
const fixture = `
import { createElement as element } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '/src/i18n';
import { AgentUsagePage } from '/src/pages/AgentUsagePage';
import '/src/styles/index.css';
const now = new Date();
const localDay = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const date = localDay(now);
const older = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 10, 12);
const rows = Array.from({ length: 24 }, (_, i) => ({
  timestamp: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, i).toISOString(),
  source: i % 2 ? 'claude' : 'codex', model: i % 2 ? 'model-beta' : 'model-alpha',
  ...(i === 23 ? {} : { inputTokens: i === 0 ? 0 : 1000 + i }),
  ...(i === 0 ? {} : { outputTokens: 2000 + i }),
  ...(i >= 20 ? { cacheReadTokens: i === 20 ? 0 : 1000 + i } : {}),
  ...(i === 22 ? { cacheCreationTokens: 2044 } : {}),
  ...(i === 20 ? { status: 'success', reasoningEffort: 'high', latencyMs: 2000, ttftMs: 500, costUSD: 0, costEstimated: false } : {}),
  ...(i === 21 ? { status: 'failed', reasoningEffort: ' ', latencyMs: 1000, costUSD: 0.005, costEstimated: true } : {}),
  ...(i === 22 ? { latencyMs: 2000 } : {}),
  ...(i === 23 ? { status: 'canceled' } : {}),
  totalTokens: i === 0 ? 0 : 3000 + i,
}));
rows.push({ timestamp: older.toISOString(), source: 'claude', model: 'model-old', status: 'failed' });
window.detailQueries = [];
window.syncCount = 0;
window.callbacks = new Map();
window.listeners = new Map();
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener(event) { window.listeners.delete(event); } };
window.__TAURI_INTERNALS__ = {
  transformCallback(callback) { const id = window.callbacks.size + 1; window.callbacks.set(id, callback); return id; },
  async invoke(command, payload) {
    if (command === 'plugin:event|listen') { window.listeners.set(payload.event, payload.handler); return payload.handler; }
    if (command === 'plugin:event|unlisten') return null;
    if (command === 'sync_agent_usage') {
      window.syncCount++;
      return { skipped: false, changedFiles: 0, scannedFiles: 0, durationMs: 0, lastSyncAt: now.toISOString() };
    }
    if (command === 'get_agent_usage') return {
      schemaVersion: 2, generatedAt: now.toISOString(), lastSyncAt: now.toISOString(), syncing: false,
      bucket: 'day', rangeStart: date, rangeEnd: date,
      totals: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUSD: 0, samples: 0, days: 0 },
      previous: null, sources: [], timeline: [], calendar: [], hourly: [],
    };
    if (command === 'get_agent_usage_details') {
      const query = payload?.query || {};
      window.detailQueries.push(structuredClone(query));
      const matches = rows.filter(row => {
        const day = localDay(new Date(row.timestamp));
        return (!query.sources?.length || query.sources.includes(row.source))
          && (!query.model || query.model === row.model)
          && (!query.start || day >= query.start.slice(0, 10))
          && (!query.end || day <= query.end.slice(0, 10));
      });
      const limit = query.limit ?? 20;
      const offset = query.offset ?? 0;
      return { items: matches.slice(offset, offset + limit), total: matches.length, limit, offset,
        models: ['model-alpha', 'model-beta', 'model-old'], sources: ['claude', 'codex'] };
    }
    return null;
  },
};
createRoot(document.getElementById('root')).render(element(I18nProvider, null,
  element('main', { className: 'workspace', style: { display: 'block', containerType: 'inline-size', containerName: 'workspace', padding: '20px', maxWidth: '1400px', margin: 'auto' } },
    element(AgentUsagePage))));
`;

(async () => {
  let browser;
  let server;
  try {
    const { createServer } = await import('vite');
    server = await createServer({
      configFile: false, root: path.resolve(__dirname, '..'), logLevel: 'error',
      plugins: [{
        name: 'agent-usage-details-fixture',
        resolveId(id) { if (id === '/__agent-details.js') return id; },
        load(id) { if (id === '/__agent-details.js') return fixture; },
        configureServer(vite) {
          vite.middlewares.use('/__agent-details.html', async (_request, response, next) => {
            try {
              const html = await vite.transformIndexHtml('/__agent-details.html', '<html lang="en"><head></head><body><div id="root"></div><script type="module" src="/__agent-details.js"></script></body></html>');
              response.setHeader('Content-Type', 'text/html');
              response.end(html);
            } catch (error) { next(error); }
          });
        },
      }],
      server: { host: '127.0.0.1', port: 0 },
    });
    await server.listen();
    browser = await chromium.launch({ headless: true, args: ['--no-proxy-server'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__agent-details.html`);
    await page.locator('.agent-usage-range [data-value="today"][aria-checked="true"]').waitFor();
    await page.locator('#agent-usage-tab-details').click();
    assert.equal(await page.locator('#agent-usage-tab-details').getAttribute('aria-selected'), 'true');
    const panel = page.locator('#agent-usage-tab-panel');
    const table = panel.locator('table');
    const bodyRows = table.locator('tbody tr');
    await page.waitForFunction(() => window.detailQueries.length > 0);
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 20);
    const firstQuery = await page.evaluate(() => window.detailQueries.at(-1));
    assert.equal(firstQuery.limit, 20, 'default page is bounded to 20');
    assert.equal(firstQuery.offset, 0);
    assert.ok(firstQuery.start && firstQuery.end, 'today range is sent to the backend');
    assert.equal(firstQuery.start.slice(0, 10), firstQuery.end.slice(0, 10));
    const headers = await table.locator('thead th').allTextContents();
    for (const unavailable of ['Provider', 'Key', 'Result', 'Total Duration', 'First Token Latency']) {
      assert.ok(!headers.includes(unavailable), `hide unavailable ${unavailable} column`);
    }
    assert.ok(headers.includes('Token'), `token column exists: ${headers}`);
    assert.ok(!headers.includes('Cache') && !headers.includes('Request cost'), 'entirely absent metrics hide their columns');
    assert.equal(await bodyRows.first().locator('[aria-label="Input: 0"]').count(), 1, `explicit zero is rendered: ${await bodyRows.first().innerHTML()}`);
    assert.equal(await bodyRows.first().locator('[aria-label^="Output:"]').count(), 0, 'missing output is not rendered as zero');
    assert.equal(await bodyRows.nth(1).locator('[aria-label^="Output:"]').count(), 1, 'present output is rendered');

    const next = panel.getByRole('button', { name: 'Next', exact: true });
    const previous = panel.getByRole('button', { name: 'Previous', exact: true });
    assert.equal(await previous.isDisabled(), true);
    await next.click();
    await page.waitForFunction(() => window.detailQueries.at(-1)?.offset === 20);
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 4);
    assert.equal(await next.isDisabled(), true);
    assert.equal(await previous.isDisabled(), false);
    const secondHeaders = await table.locator('thead th').allTextContents();
    assert.ok(secondHeaders.includes('Cache') && secondHeaders.includes('Request cost'), 'zero-valued metrics keep their columns');
    const cacheCell = (i) => bodyRows.nth(i).locator('td').nth(secondHeaders.indexOf('Cache'));
    assert.equal(await cacheCell(0).locator('strong').innerText(), '0.00%', 'explicit zero reads show a zero hit rate');
    assert.equal(await cacheCell(1).locator('strong').innerText(), '50.00%', 'a write count is not required');
    assert.equal(await cacheCell(1).locator('.cache-write').count(), 0, 'missing writes stay hidden');
    const rateBox = await cacheCell(1).locator('strong').boundingBox();
    const readBox = await cacheCell(1).locator('.cache-read').boundingBox();
    assert.ok(rateBox.y + rateBox.height <= readBox.y, 'percentage is above the read count');
    assert.equal(await cacheCell(2).locator('strong').innerText(), '25.00%', 'reported writes count toward prompt tokens');
    assert.equal(await cacheCell(3).locator('strong').count(), 0, 'missing input does not imply a full cache hit');
    assert.equal(await cacheCell(3).locator('.cache-read').count(), 1, 'known reads remain visible without a rate');
    const modelCell = (i) => bodyRows.nth(i).locator('td').nth(secondHeaders.indexOf('Model'));
    assert.equal(await modelCell(0).locator('strong + small').innerText(), 'high');
    assert.equal(await modelCell(1).locator('small').count(), 0, 'blank effort leaves no extra line');
    assert.equal(await modelCell(2).locator('small').count(), 0, 'missing effort does not become auto');
    const first = await bodyRows.first().innerText();
    assert.match(first, /\$0\.00/);
    assert.equal(await bodyRows.first().locator('td:last-child small').innerText(), 'Reported');
    assert.match(first, /1346\.7 t\/s/); // 2020 output tokens / (2000 - 500) ms
    assert.match(first, /Generation/);
    assert.equal(await bodyRows.first().locator('.usage-result.success').count(), 1);
    const failed = bodyRows.nth(1);
    assert.equal(await failed.locator('.usage-result.failed').count(), 1);
    assert.equal(await failed.locator('td:last-child small').innerText(), 'Estimated');
    assert.doesNotMatch(await failed.innerText(), /t\/s/);
    const noStatus = bodyRows.nth(2);
    assert.equal(await noStatus.locator('.usage-result').count(), 0);
    assert.match(await noStatus.innerText(), /1011\.0 t\/s/); // 2022 output tokens / 2 s
    assert.match(await noStatus.innerText(), /End-to-end/);
    assert.equal(await bodyRows.nth(3).locator('.usage-result.canceled').count(), 1);

    async function choose(label, option) {
      await panel.getByRole('combobox', { name: label, exact: true }).click();
      await page.getByRole('option', { name: option, exact: true }).click();
    }
    await choose('Model', 'model-alpha');
    await page.waitForFunction(() => window.detailQueries.at(-1)?.model === 'model-alpha');
    let query = await page.evaluate(() => window.detailQueries.at(-1));
    assert.equal(query.offset, 0, 'changing model resets pagination');
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 12);
    assert.equal(await next.isDisabled(), true);
    await choose('Source', 'Claude Code');
    await page.waitForFunction(() => window.detailQueries.at(-1)?.sources?.includes('claude'));
    query = await page.evaluate(() => window.detailQueries.at(-1));
    assert.equal(query.model, 'model-alpha');
    assert.equal(query.offset, 0);
    await panel.getByText('No usage records match the current filters').waitFor();
    assert.equal(await bodyRows.count(), 0, 'no matching model/source combination');

    await choose('Model', 'All Models');
    await page.waitForFunction(() => !window.detailQueries.at(-1)?.model);
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 12);
    await choose('Source', 'All sources');
    await page.waitForFunction(() => !window.detailQueries.at(-1)?.sources?.length);
    await choose('Time range', 'Last 30 Days');
    await page.waitForFunction(() => window.detailQueries.at(-1)?.start?.slice(0, 10) < window.detailQueries.at(-1)?.end?.slice(0, 10));
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 20);
    await next.click();
    await page.waitForFunction(() => window.detailQueries.at(-1)?.offset === 20);
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 5);
    const olderFailure = bodyRows.last();
    assert.match(await olderFailure.innerText(), /model-old/, 'wider range includes older history');
    assert.equal(await olderFailure.locator('.usage-result.failed').count(), 1);
    assert.equal((await olderFailure.locator('td.agent-detail-total').innerText()).trim(), '', 'failure without usage does not show zero tokens');
    assert.doesNotMatch(await olderFailure.innerText(), /\$|t\/s/, 'failure without usage has no price or speed');

    const beforeRefresh = await page.evaluate(() => ({ queries: window.detailQueries.length, sync: window.syncCount }));
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForFunction(({ queries, sync }) => window.detailQueries.length > queries && window.syncCount > sync, beforeRefresh);
    query = await page.evaluate(() => window.detailQueries.at(-1));
    assert.equal(query.offset, 20, 'refresh preserves the selected page');
    await panel.locator('select.usage-page-size-select').selectOption('50');
    await page.waitForFunction(() => window.detailQueries.at(-1)?.limit === 50);
    query = await page.evaluate(() => window.detailQueries.at(-1));
    assert.equal(query.offset, 0, 'changing page size resets pagination');
    await page.waitForFunction(() => document.querySelectorAll('#agent-usage-tab-panel table tbody tr').length === 25);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await panel.getByRole('combobox', { name: 'Model', exact: true }).isVisible(), true);
    assert.equal(await previous.isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('agent-usage-details-ui: all assertions passed');
  } finally {
    await browser?.close();
    await server?.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
