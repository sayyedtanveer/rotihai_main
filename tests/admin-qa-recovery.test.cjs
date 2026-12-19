const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const {isQaRecoverySite, qaRecoverySql, qaUsernameQuery} =
  require('tsx/cjs/api').require('../client/src/pages/admin/qaRecovery.ts', __filename);

test('operator reset is specific to the QA web and API origins together', () => {
  const site = 'https://rotihai-qa-frontend.onrender.com';
  const api = 'https://rotihai-main-uzjl.onrender.com';
  assert.ok(isQaRecoverySite(site, api));
  assert.ok(isQaRecoverySite(site, api + '/'));
  for (const [origin, target] of [[site, undefined], [site, 'https://example.invalid'],
    ['https://example.invalid', api], [site + '.invalid', api], [site, api + '.invalid']])
    assert.equal(isQaRecoverySite(origin, target), false);
});

test('operator query accepts only a username, bcrypt hash, event ID and timestamp', () => {
  const pw = crypto.randomBytes(24).toString('hex');
  const hash = bcrypt.hashSync(pw, 12);
  const reference = crypto.randomUUID();
  const script = qaRecoverySql('qa-fixture', hash, reference, Date.now());
  assert.ok(!script.includes(pw) && script.includes(hash));
  assert.match(script, /access_disabled_at IS NULL AND NOT a.access_managed/);
  assert.match(script, /session_version = session_version \+ 1/);
  assert.match(script, /admin_access_events/);
  assert.match(script, /interval '10 minutes'/);
  assert.doesNotMatch(qaUsernameQuery, /password_hash|UPDATE|DELETE|INSERT/);
  for (const username of ['', 'x'.repeat(51), "not'valid", 'a\nb', '$recovery$'])
    assert.throws(() => qaRecoverySql(username, hash, reference, Date.now()));
  assert.throws(() => qaRecoverySql('user', pw, reference, Date.now()));
  assert.throws(() => qaRecoverySql('user', hash, "bad'", Date.now()));
  assert.throws(() => qaRecoverySql('user', hash, reference, NaN));
});
