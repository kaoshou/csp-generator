const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../scripts/core.js');

const project = core.createProject();
project.directives = { 'default-src': ["'self'"], 'report-to': ['ops'] };
project.reportingEndpoint = 'https://reports.test/csp?app=main&env=test';
const [policy, endpoint] = core.exportConfig(project, 'header').split('\n');
const enforce = policy.replace('-Report-Only', '');
const statuses = text => core.compareResponseHeaders(project, text).map(row => row.status);

test('comparison matches header names case-insensitively and values exactly, in either order', () => {
  assert.deepEqual(statuses(endpoint + '\r\n' + policy.toLowerCase().replace(': ', ':\t') + '  \r\n'), ['match', 'match']);
  assert.deepEqual(statuses(policy.replace('self', 'SELF') + '\n' + endpoint.replace('main', 'MAIN')), ['different', 'different']);
  assert.deepEqual(core.compareResponseHeaders({ ...project, mode: 'enforce', reportingEndpoint: '' }, enforce), [
    { name: 'Content-Security-Policy', status: 'match' }
  ]);
});

test('comparison surfaces missing, extra, repeated and comma-combined CSP headers separately', () => {
  assert.deepEqual(statuses(enforce), ['missing', 'missing', 'extra']);
  assert.deepEqual(statuses([policy, endpoint, enforce].join('\n')), ['match', 'match', 'extra']);
  assert.deepEqual(statuses([policy, policy.toLowerCase(), endpoint, endpoint].join('\n')), ['multiple', 'multiple']);
  assert.deepEqual(statuses(policy + ", default-src 'none';"), ['multiple', 'missing']);
  assert.deepEqual(statuses(policy + '\n' + endpoint + ', other="https://reports.test/other"'), ['match', 'different']);
});

test('comparison rejects unrelated headers or invalid input and never returns pasted values', () => {
  for (const text of ['', policy + '\nSet-Cookie: SECRET', 'HTTP/1.1 200 OK', 'default-src https:', policy + '\rhidden', 'a'.repeat(200001)]) {
    assert.throws(() => statuses(text), error => !error.message.includes('SECRET'));
  }
  const rows = core.compareResponseHeaders(project, policy + '\nReporting-Endpoints: SECRET');
  assert.doesNotMatch(JSON.stringify(rows), /SECRET/);
  assert.throws(() => core.compareResponseHeaders({ ...project, directives: {} }, policy));
});
