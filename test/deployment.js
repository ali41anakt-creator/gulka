// HTTP checks of production proxy handling; no database connection is used.
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');

if (process.argv.includes('--serve')) {
  const app = require('../src/app');
  const server = app.listen(0, '127.0.0.1', () => process.send(server.address().port));
  process.on('message', () => server.close(() => require('../src/db').pool.end().then(() => process.exit(0))));
} else {
  let checks = 0;
  async function scenario(baseUrl) {
    const child = fork(__filename, ['--serve'], {
      env: { ...process.env, NODE_ENV: 'production', VERCEL: '1', BASE_URL: baseUrl,
        JWT_SECRET: crypto.randomBytes(48).toString('hex'),
        DATABASE_URL: 'postgres://test@127.0.0.1:1/unreachable', DATABASE_SSL: 'false' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    try {
      const port = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('App startup timed out')), 10000);
        child.once('message', port => { clearTimeout(timeout); resolve(port); });
        child.once('exit', code => { clearTimeout(timeout); reject(new Error('App exited: ' + code)); });
      });
      const request = (url, options = {}) => new Promise((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path: '/api' + url,
          method: options.method || 'GET', headers: { Host: 'gulka-preview.vercel.app',
            'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json', ...options.headers },
        }, res => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
        });
        req.on('error', reject);
        req.end(options.body);
      });
      const origin = baseUrl ? 'https://gulka.example' : 'https://gulka-preview.vercel.app';
      const valid = await request('/auth/login', { method: 'POST', headers: { Origin: origin }, body: '{}' });
      assert.equal(valid.status, 400, 'HTTPS same-origin reaches request validation'); checks++;
      assert.equal(valid.headers['cache-control'], 'no-store'); checks++;
      const forbidden = await request('/auth/login', { method: 'POST', headers: { Origin: 'https://attacker.example' }, body: '{}' });
      assert.equal(forbidden.status, 403, 'Cross-origin request is rejected'); checks++;
      const malformed = await request('/auth/login', { method: 'POST', body: '{' });
      assert.equal(malformed.status, 400); checks++;
      const oversized = await request('/auth/login', { method: 'POST', body: JSON.stringify({ text: 'x'.repeat(110000) }) });
      assert.equal(oversized.status, 413); checks++;
      assert.equal((await request('/missing')).status, 404); checks++;
      assert.equal((await request('/auth/me')).status, 401); checks++;
      assert.equal((await request('/config')).status, 200); checks++;
    } finally {
      if (child.connected) {
        const exited = new Promise(resolve => child.once('exit', resolve));
        child.send('stop');
        await exited;
      } else child.kill();
    }
  }
  (async () => {
    await scenario('');
    await scenario('https://gulka.example/');
    console.log(`${checks} deployment HTTP checks passed.`);
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
