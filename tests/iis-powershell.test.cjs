const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const core = require('../scripts/core.js');

const run = promisify(execFile);
const script = path.resolve(__dirname, '../docs/Test-IisCsp.ps1');
const flags = ['-NoProfile', '-NonInteractive'];
const shells = process.platform === 'win32' ? ['pwsh', 'powershell.exe'] : ['pwsh'];
// On Windows, set IIS_TEST_SHELL=powershell.exe to exercise the .NET Framework client.
const shell = shells.find(name =>
  (!process.env.IIS_TEST_SHELL || process.env.IIS_TEST_SHELL === name) &&
  spawnSync(name, [...flags, '-Command', 'exit 0'], { windowsHide: true, timeout: 15000 }).status === 0
);

test('PowerShell checks one HTML response against exported IIS headers', {
  skip: !shell && !process.env.GITHUB_ACTIONS && !process.env.IIS_TEST_SHELL && 'PowerShell is unavailable'
}, async t => {
  assert.ok(shell, 'The selected PowerShell runtime must be available for the IIS regression suite.');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iis csp-'));
  const config = path.join(dir, 'web.config');
  t.after(async () => {
    await fs.rm(config, { force: true });
    await fs.rmdir(dir);
  });
  const project = core.createProject();
  project.directives = { 'default-src': ["'self'"], 'report-to': ['ops'] };
  project.reportingEndpoint = 'https://reports.test/csp?a=1&token=EXPECTED_SECRET';
  const xml = core.exportConfig(project, 'iis');
  const csp = 'Content-Security-Policy-Report-Only';
  const policy = core.serializePolicy(project.directives);
  const reporting = 'Reporting-Endpoints';
  const headers = { [csp]: policy, [reporting]: `ops="${project.reportingEndpoint}"` };
  const cases = {
    '/match': { expect: /Matched Reporting-Endpoints/ },
    '/enforce': {
      xml: core.exportConfig({ ...project, mode: 'enforce' }, 'iis'),
      headers: { [csp]: null, 'Content-Security-Policy': policy },
      expect: /Matched Content-Security-Policy\b/
    },
    '/extra': { headers: { 'Content-Security-Policy': 'report-uri /EXTRA_SECRET;' }, expect: /Additional Content-Security-Policy on response/ },
    '/missing': { headers: { [csp]: null }, error: /Missing Content-Security-Policy-Report-Only/ },
    '/duplicate': { headers: { [csp]: [policy, policy] }, error: /Duplicate|Mismatch/ },
    '/wrong': { headers: { [reporting]: 'ops="https://reports.test/csp?token=ACTUAL_SECRET"' }, error: /Mismatch for Reporting-Endpoints/ },
    '/json': { headers: { 'Content-Type': 'application/json' }, error: /HTML document/ },
    '/redirect': { status: 302, headers: { Location: '/match' }, error: /HTTP 302/ },
    '/missing-page': { status: 404, error: /HTTP 404/ },
    '/server-error': { status: 500, error: /HTTP 500/ }
  };
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    const fixture = cases[req.url];
    const fields = { 'Content-Type': 'text/html; charset=utf-8', ...headers, ...fixture?.headers };
    for (const [name, value] of Object.entries(fields)) if (value !== null) res.setHeader(name, value);
    res.writeHead(fixture?.status || 200);
    res.end('ok');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function check(route, fixture) {
    const result = await run(shell, [...flags, '-File', script, '-Uri', origin + route, '-ExpectedConfig', config],
      { windowsHide: true, timeout: 30000, env: { ...process.env, NO_COLOR: '1', NO_PROXY: '127.0.0.1' } }
    ).catch(error => error);
    const output = result.stdout + result.stderr;
    assert.doesNotMatch(output, /_SECRET/);
    assert.equal(result.code ?? 0, fixture.error ? 1 : 0, output);
    assert.match(output, fixture.error || fixture.expect);
    if (fixture.error) assert.doesNotMatch(output, /Matched /);
  }
  for (const [route, fixture] of Object.entries(cases)) {
    await fs.writeFile(config, fixture.xml || xml);
    await t.test(route, () => check(route, fixture));
  }
  for (const [name, invalid, error] of [
    ['DTD', xml.replace('<configuration>', '<!DOCTYPE configuration><configuration>'), /DTD/],
    ['merge fragment', core.exportConfig(project, 'iis-fragment'), /complete web\.config/],
    ['duplicate header', xml.replace('</customHeaders>', '<add name="Reporting-Endpoints" value="DUP_SECRET"/></customHeaders>'), /Duplicate Reporting-Endpoints/],
    ['empty header', xml.replace(/value="[^"]*"/, 'value=""'), /Empty Content-Security-Policy-Report-Only/]
  ]) {
    await fs.writeFile(config, invalid);
    await t.test('rejects ' + name + ' before issuing GET', () => check('/invalid', { error }));
  }
  assert.deepEqual(requests, Object.keys(cases).map(route => 'GET ' + route));
});
