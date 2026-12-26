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
    const fragment = core.exportConfig(p, 'iis-fragment');
    assert.equal(fragment, core.exportConfig(p, 'iis').split('\n')
      .filter(line => /^\s*<(add|remove) /.test(line)).map(line => line.trim()).join('\n'));
    assert.equal(fragment.split('\n').length, 4);
    p.reportingEndpoint = '';
    assert.doesNotMatch(core.exportConfig(p, 'iis'), /Reporting-Endpoints/);
  });

  test('IIS refuses a static nonce but keeps hashes and HTTP editing in ' + mode, () => {
    const p = core.createProject();
    p.mode = mode;
    for (const name of ['script-src', 'style-src-elem', 'default-src']) {
      p.directives = { [name]: ["'nonce-YWJjZA=='"] };
      for (const format of ['iis', 'iis-fragment']) {
        assert.throws(() => core.exportConfig(p, format), new RegExp(name + '.*nonce'));
      }
      assert.match(core.exportConfig(p, 'header'), /nonce-YWJjZA==/);
      assert.deepEqual(core.importProject(core.exportConfig(p, 'json')), p);
    }
    p.directives = { 'script-src': ["'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='", 'https://nonce-cdn.test'] };
    assert.match(core.exportConfig(p, 'iis-fragment'), /&apos;sha256-.*&apos; https:\/\/nonce-cdn\.test/);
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
    assert.throws(() => core.exportConfig(p, 'iis-fragment'));
  }
});
