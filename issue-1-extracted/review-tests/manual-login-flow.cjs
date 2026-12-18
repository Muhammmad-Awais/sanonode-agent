/* Mock-only checks; no backend calls or production records. */
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projectRequire = createRequire('/home/user/project/package.json');
const React = projectRequire('react');
const { create, act } = projectRequire('react-test-renderer');
const esbuild = projectRequire('esbuild');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-reset-test-'));
  const bundle = path.join(work, 'hook.cjs');
  await esbuild.build({
    entryPoints: ['/home/user/project/src/views/Profiles/EditProfile/useChangePassword.js'],
    outfile: bundle, bundle: true, format: 'cjs', platform: 'node',
    plugins: [{ name: 'mock-services', setup(build) {
      build.onResolve({ filter: /^react$/ }, () => ({ path: projectRequire.resolve('react'), external: true }));
      build.onResolve({ filter: /services\/auth(Service|Storage)$/ }, args => ({ path: args.path, namespace: 'mock' }));
      build.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({
        contents: args.path.endsWith('authService')
          ? 'export const authService = globalThis.__resetTestService'
          : 'export const authStorage = globalThis.__resetTestStorage',
        loader: 'js'
      }));
    }}]
  });
  const calls = [];
  let response = { success: true };
  let rejectReset = false;
  let rejectLogout = false;
  globalThis.__resetTestService = {
    async resetPassword() { calls.push('reset'); if (rejectReset) throw new Error('Unable to update password.'); return response; },
    async logout() { calls.push('logout'); if (rejectLogout) throw new Error('Unavailable'); },
    async login() { throw new Error('Automatic login is forbidden in this flow'); }
  };
  globalThis.__resetTestStorage = { clearSession() { calls.push('clear'); } };
  const { useChangePassword, PASSWORD_MIN } = require(bundle);
  assert.equal(PASSWORD_MIN, 8);
  let current;
  const onSuccess = (_payload, done) => { calls.push('success'); assert.equal(done.requiresSignIn, true); };
  function Harness() { current = useChangePassword({ userName: 'synthetic-login', onSuccess }); return null; }
  let root;
  await act(async () => { root = create(React.createElement(Harness)); });
  async function fill() {
    const oldValue = randomBytes(18).toString('hex');
    const newValue = randomBytes(18).toString('hex');
    await act(async () => {
      current.setField('currentPassword', oldValue);
      current.setField('newPassword', newValue);
      current.setField('confirmPassword', newValue);
    });
  }
  await fill();
  await act(async () => { await current.submit(); });
  assert.deepEqual(calls, ['reset', 'logout', 'clear', 'success']);
  for (const key of ['currentPassword', 'newPassword', 'confirmPassword']) assert.equal(current.values[key], '');
  assert.equal(current.done.requiresSignIn, true);

  calls.length = 0;
  await act(async () => { current.reset(); });
  await fill();
  response = {};
  await act(async () => { await current.submit(); });
  assert.deepEqual(calls, ['reset']);
  assert.equal(current.done, null);
  assert.match(current.banner, /did not confirm/);

  calls.length = 0;
  rejectReset = true;
  await act(async () => { await current.submit(); });
  assert.deepEqual(calls, ['reset']);
  assert.equal(current.done, null);

  calls.length = 0;
  rejectReset = false;
  rejectLogout = true;
  response = { success: true };
  await act(async () => { await current.submit(); });
  assert.deepEqual(calls, ['reset', 'logout', 'clear', 'success']);
  assert.equal(current.values.newPassword, '');
  await act(async () => { root.unmount(); });
  fs.rmSync(work, { recursive: true, force: true });
  delete globalThis.__resetTestService;
  delete globalThis.__resetTestStorage;
  console.log('PASS: manual sign-in success, malformed response, reset failure, local clear after logout failure; no automatic login.');
})().catch(error => { console.error('FAIL: manual reset checks failed. No request data logged.'); console.error(String(error.stack || '').split('\n').filter(line => line.trim().startsWith('at ')).join('\n')); process.exitCode = 1; });
