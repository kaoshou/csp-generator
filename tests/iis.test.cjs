const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../scripts/core.js');

for (const [mode, header] of [['report-only', 'Content-Security-Policy-Report-Only'], ['enforce', 'Content-Security-Policy']]) {
  test('IIS overrides only the selected inherited header in ' + mode, () => {
    const p = core.createProject();
    p.mode = mode;
    p.directives = { 'default-src': ["'self'"] };
    const xml = core.exportConfig(p, 'iis');
    assert.deepEqual(xml.match(/<(?:remove|add|clear)\b[^>]*>/g), [
      `<remove name="${header}" />`,
      `<add name="${header}" value="default-src &apos;self&apos;;" />`
    ]);
    p.reportingEndpoint = 'https://reports.test/events?app=ops&env=test';
    assert.doesNotMatch(core.exportConfig(p, 'iis'), /Reporting-Endpoints/);
    p.directives['report-to'] = ['ops'];
    assert.ok(core.exportConfig(p, 'iis').includes('<remove name="Reporting-Endpoints" />\n        <add name="Reporting-Endpoints" value="ops=&quot;https://reports.test/events?app=ops&amp;env=test&quot;" />'));
    p.reportingEndpoint = '';
    assert.doesNotMatch(core.exportConfig(p, 'iis'), /Reporting-Endpoints/);
  });
}

test('IIS rejects invalid policy, endpoint and characters that cannot be emitted in a header', () => {
  const p = core.createProject();
  p.directives = { 'report-to': ['ops'] };
  p.reportingEndpoint = 'http://reports.test/';
  assert.throws(() => core.exportConfig(p, 'iis'), /HTTPS/);
  p.reportingEndpoint = '';
  for (const value of ['a\r\nb', '<tag>', '\u0000', '\uffff']) {
    p.directives['x-future'] = [value];
    assert.throws(() => core.exportConfig(p, 'iis'));
  }
});
