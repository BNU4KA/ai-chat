import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const web = 'http://127.0.0.1:8098';
const storage = 'http://127.0.0.1:8099';
const dist = resolve(process.argv[2] ?? '.local/csp-web');
const config = await readFile(new URL('./Caddyfile', import.meta.url), 'utf8');
const policy = config.match(/^\s*header @ai_chat_html Content-Security-Policy "([^"]+)"$/m)?.[1]
  .replaceAll('{args[0]}', storage);
assert.ok(policy);
assert.match(policy, /(?:^|; )script-src 'self';/);
assert.match(policy, /(?:^|; )connect-src 'self' http:\/\/127\.0\.0\.1:8099;/);
assert.match(policy, /(?:^|; )frame-ancestors 'none'$/);

const html = await readFile(resolve(dist, 'index.html'));
const types = { '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png' };
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=', 'base64');
const exp = Math.floor(Date.now() / 1000) + 3600;
const jwtPart = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
const session = {
  access_token: `${jwtPart({ alg: 'HS256' })}.${jwtPart({ exp, sub: 'csp-user' })}.synthetic`,
  refresh_token: 'synthetic-refresh',
  expires_in: 3600,
  expires_at: exp,
  token_type: 'bearer',
  user: { id: 'csp-user', email: 'synthetic@example.test', app_metadata: {}, user_metadata: {} },
};
let exchanged = false;
let uploads = 0;
const storageServer = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, storage);
  res.setHeader('Access-Control-Allow-Origin', web);
  res.setHeader('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info, x-supabase-api-version');
  res.setHeader('Access-Control-Allow-Methods', 'POST, PUT, OPTIONS');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  if (pathname === '/auth/v1/authorize') {
    const callback = new URL(searchParams.get('redirect_to') ?? storage);
    if (callback.origin !== web || !searchParams.get('code_challenge')) return res.writeHead(400).end();
    callback.searchParams.set('code', 'synthetic-code');
    return res.writeHead(302, { Location: callback.toString() }).end();
  }
  if (pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'pkce') {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    try {
      const { auth_code, code_verifier } = JSON.parse(body);
      if (auth_code !== 'synthetic-code' || !code_verifier) return res.writeHead(400).end();
      exchanged = true;
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(session));
    } catch {
      return res.writeHead(400).end();
    }
  }
  if (pathname === '/signed-photo') return res.writeHead(200, { 'Content-Type': 'image/png' }).end(pixel);
  if (pathname === '/signed-upload' && req.method === 'PUT') {
    uploads++;
    return res.writeHead(204).end();
  }
  return res.writeHead(404).end();
});
const webServer = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, web);
  if (pathname === '/v1/csp-smoke/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write('data: synthetic SSE\n\n');
    return;
  }
  if (pathname.startsWith('/v1/')) {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":null}');
  }
  if (types[extname(pathname)]) {
    try {
      const asset = resolve(dist, `.${pathname}`);
      if (!asset.startsWith(`${dist}/`)) return res.writeHead(404).end();
      const content = await readFile(asset);
      return res.writeHead(200, { 'Content-Type': types[extname(pathname)] }).end(content);
    } catch {
      return res.writeHead(404).end();
    }
  }
  return res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': policy }).end(html);
});
const servers = [[webServer, 8098], [storageServer, 8099]];
let browser;
try {
  await Promise.all(servers.map(([server, port]) => new Promise((ready, fail) => {
    server.once('error', fail).listen(port, '127.0.0.1', ready);
  })));
  browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(10_000);
  const errors = [];
  await page.addInitScript(() => {
    window.cspViolations = [];
    window.addEventListener('securitypolicyviolation', (event) => {
      window.cspViolations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
    });
  });
  page.on('pageerror', (error) => errors.push(error.message));
  const response = await page.goto(`${web}/sign-in`);
  assert.equal(response.headers()['content-security-policy'], policy);
  try {
    await page.getByText('Continue with Google', { exact: true }).click();
    await page.waitForURL(`${web}/onboarding/key`);
  } catch (error) {
    throw new Error(JSON.stringify({
      path: new URL(page.url()).pathname,
      errors,
      violations: await page.evaluate(() => window.cspViolations),
      text: (await page.locator('body').innerText()).slice(0, 400),
      exchanged,
    }), { cause: error });
  }
  assert.equal(exchanged, true);
  assert.deepEqual(errors, []);
  const nonEvalViolations = () => page.evaluate(() =>
    window.cspViolations.filter(({ directive, blocked }) => directive !== 'script-src' || blocked !== 'eval'),
  );
  assert.deepEqual(await nonEvalViolations(), []);

  const result = await page.evaluate(async (origin) => {
    const response = await fetch('/v1/csp-smoke/events');
    const reader = response.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    const upload = await fetch(`${origin}/signed-upload`, { method: 'PUT', body: 'synthetic' });
    const photo = new Image();
    photo.src = `${origin}/signed-photo`;
    await photo.decode();
    const unlisted = await fetch(`${origin.replace('127.0.0.1', 'localhost')}/signed-photo`)
      .then(() => false, () => true);
    return { event: new TextDecoder().decode(value), upload: upload.status, width: photo.width, unlisted };
  }, storage);
  assert.deepEqual(result, { event: 'data: synthetic SSE\n\n', upload: 204, width: 1, unlisted: true });
  assert.equal(uploads, 1);
  await page.waitForFunction(() => window.cspViolations.some(({ directive }) => directive === 'connect-src'));
  const violations = (await nonEvalViolations()).map(({ directive, blocked }) => [directive, new URL(blocked).origin]);
  assert.deepEqual(violations, [['connect-src', 'http://localhost:8099']]);
  assert.deepEqual(errors, []);
  console.log({ cspSmoke: 'passed', chromium: browser.version() });
} finally {
  await browser?.close();
  for (const [server] of servers) {
    server.close();
    server.closeAllConnections();
  }
}
