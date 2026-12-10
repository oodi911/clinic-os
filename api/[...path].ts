import type { IncomingMessage, ServerResponse } from 'node:http';

type ProxyRequest = IncomingMessage & {
  body?: unknown;
  url?: string;
  method?: string;
};

const FORWARDED_HEADERS = ['accept', 'content-type', 'cookie', 'authorization', 'x-device-id'] as const;

/** Same-origin Vercel API proxy for the separately hosted Clinic OS demo server. */
export default async function handler(req: ProxyRequest, res: ServerResponse): Promise<void> {
  const backendUrl = process.env.BACKEND_URL?.trim().replace(/\/+$/, '');
  const proxySecret = process.env.DEMO_PROXY_SECRET?.trim();

  if (!backendUrl || !proxySecret) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, errorCode: 'ERR_DEMO_BACKEND_NOT_CONFIGURED', error: 'The demo backend has not been connected yet.' }));
    return;
  }

  try {
    const incomingUrl = new URL(req.url ?? '/api', 'https://clinic-os-proxy.invalid');
    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, backendUrl + '/');
    const headers = new Headers();

    for (const name of FORWARDED_HEADERS) {
      const value = req.headers[name];
      if (typeof value === 'string') headers.set(name, value);
    }
    headers.set('x-clinic-demo-proxy-secret', proxySecret);
    headers.set('x-forwarded-proto', 'https');

    const method = (req.method ?? 'GET').toUpperCase();
    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      if (typeof req.body === 'string') body = req.body;
      else if (Buffer.isBuffer(req.body)) body = req.body.toString('utf8');
      else if (req.body !== undefined) {
        body = JSON.stringify(req.body);
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
      }
    }

    const upstream = await fetch(targetUrl, { method, headers, body, redirect: 'manual' });
    res.statusCode = upstream.status;
    upstream.headers.forEach((value, name) => {
      if (!['content-encoding', 'content-length', 'transfer-encoding', 'set-cookie'].includes(name.toLowerCase())) {
        res.setHeader(name, value);
      }
    });

    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, errorCode: 'ERR_DEMO_BACKEND_UNAVAILABLE', error: 'The demo backend could not be reached.' }));
  }
}
