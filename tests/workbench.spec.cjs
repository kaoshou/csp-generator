const path = require('node:path');
const { test, expect } = require('@playwright/test');

test('workbench browser regression suite', async ({ page, baseURL }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  // Pages excludes the test harness. Intercept just its two files in a fresh
  // browser context so the iframe loads the published app on its own origin.
  if (process.env.CSP_BASE_URL) {
    for (const file of ['browser.html', 'browser.js']) {
      await page.route(new URL('tests/' + file, baseURL).href, route =>
        route.fulfill({ path: path.join(__dirname, file) })
      );
    }
  }
  await page.goto('tests/browser.html');
  await expect(page.frameLocator('#app').locator('#directives > :first-child')).toBeAttached();
  await page.locator('#run').click();
  await expect(page.locator('#summary')).toContainText('完成', { timeout: 45000 });

  const failures = await page.locator('#results .fail').allTextContents();
  expect(failures).toEqual([]);
  await expect(page.locator('#summary')).toHaveText(/^完成：\d+ 通過，0 失敗。$/);
  await expect(page.locator('#results .pass').first()).toBeVisible();
  expect(errors).toEqual([]);
  console.log(await page.locator('#summary').innerText());
});

test('downloaded IIS XML decodes to the HTTP headers shown in the editor', async ({ page }) => {
  await page.goto('index.html');
  await page.locator('.header-actions [data-action="open-import"]').click();
  await page.locator('#import-text').fill("Content-Security-Policy-Report-Only: default-src 'self'; report-to ops;\nReporting-Endpoints: ops=\"https://reports.test/log?a=1&b=2\"");
  await page.locator('#preview-import').click();
  await page.locator('#apply-import').click();
  for (const mode of ['report-only', 'enforce']) {
    await page.locator(`[data-mode="${mode}"]`).click();
    await page.locator('#output-format').selectOption('header');
    const expected = await page.locator('#policy-output').inputValue();
    await page.locator('#output-format').selectOption('iis');
    await expect(page.locator('#output-note')).toContainText('覆寫整個 Reporting-Endpoints');
    await expect(page.locator('#output-note')).toContainText(mode === 'report-only' ? '既有強制政策仍會封鎖' : '原有 Report-Only');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download-output').click()]);
    expect(download.suggestedFilename()).toBe('web.config');
    const xml = await require('node:fs/promises').readFile(await download.path(), 'utf8');
    expect(xml).toBe(await page.locator('#policy-output').inputValue());
    const headers = await page.evaluate(text => {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      return [...doc.querySelectorAll('configuration > system\\.webServer > httpProtocol > customHeaders > add')]
        .map(el => el.getAttribute('name') + ': ' + el.getAttribute('value')).join('\n');
    }, xml);
    expect(headers).toBe(expected);

    await page.locator('#iis-scope').selectOption('iis-fragment');
    await expect(page.locator('#output-note')).toContainText('合併到現有 customHeaders');
    const [fragment] = await Promise.all([page.waitForEvent('download'), page.locator('#download-output').click()]);
    expect(fragment.suggestedFilename()).toBe('customHeaders.fragment.txt');
    const entries = await require('node:fs/promises').readFile(await fragment.path(), 'utf8');
    expect(entries).toBe(xml.split('\n').filter(line => /^\s*<(remove|add) /.test(line)).map(line => line.trim()).join('\n'));
    expect(entries).toBe(await page.locator('#policy-output').inputValue());
    await page.locator('#iis-scope').selectOption('iis');
  }
});

test('IIS options reflect missing reporting details and block fixed nonces without changing the draft', async ({ page }) => {
  await page.goto('index.html');
  const format = page.locator('#output-format');
  await format.selectOption('iis');
  await expect(page.locator('#output-note')).toContainText('Console');
  await page.locator('.advanced-panel summary').click();
  await page.locator('#reporting-endpoint').fill('https://reports.test/events');
  await expect(page.locator('#output-note')).toContainText('尚未啟用 report-to');
  await page.locator('.header-actions [data-action="open-import"]').click();
  await page.locator('#import-text').fill("Content-Security-Policy: script-src 'nonce-YWJjZA=='; report-to ops;");
  await page.locator('#preview-import').click();
  await page.locator('#apply-import').click();
  for (const scope of ['iis', 'iis-fragment']) {
    await page.locator('#iis-scope').selectOption(scope);
    await expect(page.locator('#policy-output')).toHaveValue(/script-src.*nonce/);
    await expect(page.locator('#copy-output')).toBeDisabled();
    await expect(page.locator('#download-output')).toBeDisabled();
  }
  await format.selectOption('header');
  await expect(page.locator('#iis-options')).toBeHidden();
  await expect(page.locator('#policy-output')).toHaveValue(/^Content-Security-Policy: script-src 'nonce-YWJjZA=='/);
  await expect(page.locator('#download-output')).toBeEnabled();
  await page.locator('[data-rule="script-src"] summary').click();
  await page.locator('[data-values="script-src"]').fill("'self'");
  await format.selectOption('iis');
  await expect(page.locator('#output-note')).toContainText('回應已有 ops 群組');
  await expect(page.locator('#download-output')).toBeEnabled();
});

test('local response comparison flags coexisting policies and clears input on close', async ({ page }) => {
  await page.goto('index.html');
  const expected = await page.locator('#policy-output').inputValue();
  await page.locator('#output-format').selectOption('iis');
  await page.locator('#open-response').click();
  const input = page.locator('#response-text');
  const result = page.locator('#response-result');
  await input.fill(expected + "\nContent-Security-Policy: default-src 'none';");
  await page.locator('#compare-response').click();
  await expect(result).toContainText('與草稿一致');
  await expect(result).toContainText('另有強制政策');
  await input.fill('Set-Cookie: PRIVATE_EXAMPLE');
  await expect(result).toBeEmpty();
  await page.locator('#compare-response').click();
  await expect(result).toContainText('請移除其他行');
  await expect(result).not.toContainText('PRIVATE_EXAMPLE');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  await expect(result).toBeEmpty();
  await page.locator('#output-format').selectOption('header');
  await expect(page.locator('#policy-output')).toHaveValue(expected);
  await page.locator('[data-view="rollout"]').click();
  await page.locator('#view-rollout [data-action="open-response"]').click();
  await expect(page.locator('#response-mode')).toContainText('Report-Only');
  await input.fill(expected);
  await page.locator('#compare-response').click();
  await expect(result).toContainText('與草稿一致');
  await page.locator('#response-dialog .dialog-actions [data-close]').click();
  await expect(page.locator('[data-rollout-check="response"]')).not.toBeChecked();
});

for (const strategy of ['preserve', 'only']) {
  test(`browser enforces the exported ${strategy} hash policy`, async ({ page }) => {
    const inlineScript = 'document.body.dataset.inline = "loaded";';
    await page.goto('index.html');
    await page.locator('.header-actions [data-action="open-import"]').click();
    await page.locator('#import-text').fill("Content-Security-Policy: default-src 'self';");
    await page.locator('#preview-import').click();
    await page.locator('#apply-import').click();
    await page.locator('[data-view="guidance"]').click();
    await page.locator('[data-action="open-hash"]').click();
    await page.locator('#hash-target').selectOption('script-src-elem');
    await page.locator('#hash-content').fill(inlineScript);
    await page.locator('#calculate-hash').click();
    await page.locator('#add-hash').click();
    await page.locator('#hash-strategy').selectOption(strategy);
    await page.locator('#apply-hash').click();
    await page.locator('#output-format').selectOption('header');
    const header = await page.locator('#policy-output').inputValue();
    expect(header).toMatch(/^Content-Security-Policy: [^\r\n]+$/);

    // Both resources are provided in memory. The browser receives an actual
    // enforcing response header and executes two fixed marker scripts.
    const fixture = 'https://workbench-fixture.invalid/';
    await page.route(fixture + '**', route => {
      switch (new URL(route.request().url()).pathname) {
        case '/':
          return route.fulfill({
            contentType: 'text/html',
            headers: { 'Content-Security-Policy': header.slice('Content-Security-Policy: '.length) },
            body: `<!doctype html><body><script>${inlineScript}</script><script src="marker.js"></script></body>`
          });
        case '/marker.js':
          return route.fulfill({ contentType: 'text/javascript', body: 'document.body.dataset.external = "loaded";' });
        default:
          return route.fulfill({ status: 404 });
      }
    });
    await page.goto(fixture, { waitUntil: 'load' });
    await expect(page.locator('body')).toHaveAttribute('data-inline', 'loaded');
    expect(await page.locator('body').getAttribute('data-external')).toBe(strategy === 'preserve' ? 'loaded' : null);
  });
}

test.describe('mobile navigation', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('workbench tabs, primer contents and return link', async ({ page, baseURL }) => {
    await page.goto('index.html');
    for (const view of ['guidance', 'simulator', 'rollout', 'learn', 'editor']) {
      const tab = page.locator(`.workspace-nav [data-view="${view}"]`);
      await tab.tap();
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#view-' + view)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    const [primer] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('.hero a[href="about-csp.html"]').tap()
    ]);
    await expect(primer.locator('#primer-title')).toBeVisible();
    await primer.locator('nav a[href="#history"]').tap();
    await expect(primer).toHaveURL(new URL('about-csp.html#history', baseURL).href);
    await expect(primer.locator('#history')).toBeInViewport();
    await primer.locator('.primer-back').tap();
    await expect(primer).toHaveURL(new URL('index.html#editor', baseURL).href);
    await expect(primer.locator('#view-editor')).toBeVisible();
  });

  test('IIS merge and response check fit a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto('index.html');
    await page.locator('[data-action="jump-output"]').tap();
    await page.locator('#output-format').selectOption('iis');
    await page.locator('#iis-scope').selectOption('iis-fragment');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator('#open-response').tap();
    await page.locator('#response-text').fill("Content-Security-Policy-Report-Only: default-src 'self';");
    await page.locator('#compare-response').tap();
    await expect(page.locator('#response-result')).toContainText('值不同');
    expect(await page.locator('#response-dialog').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
    await page.locator('#response-dialog .dialog-actions [data-close]').tap();
    await expect(page.locator('#response-text')).toHaveValue('');
  });
});
