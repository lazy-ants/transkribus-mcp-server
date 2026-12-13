import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import util from 'node:util';
import axios, { AxiosError } from 'axios';

/**
 * #104 — opt-in OAuth2 bearer token for TrpServer (TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN).
 *
 * Same harness as login-dedup.test.ts: the REAL axios.create with networking
 * swapped out through a test-controlled adapter, so the production interceptors
 * actually run. (The fully mocked instance in transkribus-client.test.ts turns
 * interceptors.use into a no-op, so header assertions there would test nothing.)
 *
 * Every bearer case also configures a user name, a password and a session id, so
 * a fallback to the cookie path or to /auth/login would be possible — and visible.
 */

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    getPassword(): Promise<string | undefined> {
      return Promise.resolve(undefined);
    }
  },
}));

type Config = Record<string, unknown>;
type StubAdapter = (config: Config) => Promise<Config>;

const { getAdapter, setAdapter } = vi.hoisted(() => {
  let current: StubAdapter | null = null;
  return {
    getAdapter: (): StubAdapter | null => current,
    setAdapter: (fn: StubAdapter): void => {
      current = fn;
    },
  };
});

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: Config = {}) =>
        actual.default.create({
          ...config,
          adapter: ((cfg: Config) => {
            const adapter = getAdapter();
            if (!adapter) return Promise.reject(new Error('test adapter not configured'));
            return adapter(cfg);
          }) as never,
        }),
    },
  };
});

// Synthetic values. None contains a session-key pattern, so the redaction layer
// has to find the token by value, not by shape.
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.synthetic-trpserver-token-104.c2lnbmF0dXJl';
const PROCESSING_TOKEN = 'synthetic-processing-token-must-not-be-sent';
const PASSWORD = 'synthetic-password-value-104';
const SESSION = 'synthetic-configured-session-104';
const TOMCAT_401 =
  '<!doctype html><html lang="en"><head><title>HTTP Status 401 – Unauthorized</title></head>' +
  '<body><h1>HTTP Status 401 – Unauthorized</h1></body></html>';
const TOKEN_REJECTED =
  'Transkribus answered HTTP 401 to a request sent with TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN: the token is ' +
  'likely invalid or expired. Set a fresh token; legacy login is not attempted while it is set.';

function header(config: Config, name: string): unknown {
  const headers = config.headers as { get?: (n: string) => unknown } & Record<string, unknown>;
  return typeof headers.get === 'function' ? headers.get(name) : headers[name];
}

function ok(config: Config, data: unknown): Config {
  return { status: 200, statusText: 'OK', headers: {}, config, data };
}

function httpError(config: Config, status: number, data: unknown, headers: Record<string, string> = {}): AxiosError {
  const response = { status, statusText: 'Error', headers, config, data };
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config as never, undefined, response as never);
}

/** Every surface a log line or a client could reach: deep inspect (cause and
 *  response included), the stack, and the JSON forms of the error and its cause. */
function surfaces(err: unknown): string {
  const e = err as Error & { cause?: { toJSON?: () => unknown } };
  return [
    util.inspect(err, { depth: null }),
    String(e.stack),
    JSON.stringify(err),
    JSON.stringify(e.cause?.toJSON?.() ?? null),
  ].join('\n');
}

/** What the adapter saw, captured when the request was made: an error path
 *  later scrubs the credential headers off the same config object in place. */
interface Seen {
  url: unknown;
  authorization: unknown;
  cookie: unknown;
  uri: string;
}

function capture(config: Config): Seen {
  return {
    url: config.url,
    authorization: header(config, 'Authorization'),
    cookie: header(config, 'Cookie'),
    uri: axios.getUri(config as never),
  };
}

describe('TrpServer bearer token (#104)', () => {
  let seen: Seen[];

  beforeEach(() => {
    vi.resetModules();
    seen = [];
    vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', TOKEN);
    vi.stubEnv('TRANSKRIBUS_ACCESS_TOKEN', PROCESSING_TOKEN);
    vi.stubEnv('TRANSKRIBUS_USER', 'synthetic-user');
    vi.stubEnv('TRANSKRIBUS_PASSWORD', PASSWORD);
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', SESSION);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const logins = (): Seen[] => seen.filter((c) => c.url === '/auth/login');

  it('sends the token as a Bearer header to the TrpServer origin, with no cookie and no login', async () => {
    setAdapter(async (config) => {
      seen.push(capture(config));
      return ok(config, { ok: true });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    expect(await transkribusRequest('GET', '/collections')).toEqual({ ok: true });

    expect(seen).toHaveLength(1);
    expect(logins()).toHaveLength(0);
    expect(seen[0].authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0].cookie).toBeUndefined();
    expect(seen[0].uri).toBe('https://transkribus.eu/TrpServer/rest/collections');
  });

  it('uses the token on the multipart upload path too', async () => {
    setAdapter(async (config) => {
      seen.push(capture(config));
      return ok(config, { uploaded: true });
    });

    const { transkribusUpload } = await import('../services/transkribus.js');
    const form = new FormData();
    form.append('img', new Blob([new Uint8Array([1, 2, 3])]), 'page.jpg');
    expect(await transkribusUpload('/uploads/7', form, undefined, 'PUT')).toEqual({ uploaded: true });

    expect(seen).toHaveLength(1);
    expect(seen[0].uri).toBe('https://transkribus.eu/TrpServer/rest/uploads/7');
    expect(logins()).toHaveLength(0);
    expect(seen[0].authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0].cookie).toBeUndefined();
  });

  it('works with the token as the only configured credential', async () => {
    vi.stubEnv('TRANSKRIBUS_USER', undefined);
    vi.stubEnv('TRANSKRIBUS_PASSWORD', undefined);
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', undefined);
    setAdapter(async (config) => {
      seen.push(capture(config));
      return ok(config, { ok: true });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    expect(await transkribusRequest('GET', '/auth/details')).toEqual({ ok: true });
    expect(seen[0].authorization).toBe(`Bearer ${TOKEN}`);
  });

  it.each([
    ['a Tomcat HTML body', TOMCAT_401, {}],
    ['a string body echoing the token', `token ${TOKEN} rejected`, {}],
    ['a {message} body echoing the token', { message: `invalid token ${TOKEN}` }, {}],
    ['a response header echoing the token', TOMCAT_401, { 'x-debug': TOKEN }],
  ])('reports a 401 with %s as a rejected token: no retry, no login, no credential in the error', async (_label, body, headers) => {
    setAdapter(async (config) => {
      seen.push(capture(config));
      throw httpError(config, 401, body, headers as Record<string, string>);
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    const thrown = (await transkribusRequest('GET', '/collections').catch((e: unknown) => e)) as Error;

    expect(thrown).toBeInstanceOf(Error);
    expect(thrown.message).toBe(TOKEN_REJECTED);
    // The sanitized AxiosError stays attached for diagnosis.
    expect(thrown.cause).toBeInstanceOf(AxiosError);
    expect(seen).toHaveLength(1);
    expect(logins()).toHaveLength(0);
    const text = surfaces(thrown);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(SESSION);
  });

  it('drops the cause of a 401 whose response cannot be fully sanitized', async () => {
    // An inline session-key pattern has no reliable value boundary, so the
    // redaction layer reports itself incomplete and nothing upstream is chained.
    setAdapter(async (config) => {
      seen.push(capture(config));
      throw httpError(config, 401, `rejected; JSESSIONID=${TOKEN}`);
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    const thrown = (await transkribusRequest('GET', '/collections').catch((e: unknown) => e)) as Error;

    expect(thrown.message).toBe(TOKEN_REJECTED);
    expect(thrown.cause).toBeUndefined();
    expect(logins()).toHaveLength(0);
    expect(surfaces(thrown)).not.toContain(TOKEN);
  });

  it.each([
    ['an embedded space', 'abc def'],
    ['a control character', 'abc\x1bdef'],
    ['a control character only', '\x1b'],
    ['a zero-width space', 'abc\u{200b}def'],
  ])('refuses a token with %s before any request, without echoing it', async (_label, value) => {
    vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', value);
    setAdapter(async (config) => {
      seen.push(capture(config));
      return ok(config, { ok: true });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    const thrown = (await transkribusRequest('GET', '/collections').catch((e: unknown) => e)) as Error;

    expect(thrown.message).toBe(
      'TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN contains spaces or characters outside printable ASCII; ' +
      'set the access token exactly as issued.'
    );
    expect(seen).toHaveLength(0);
  });

  it('value-redacts a token echoed by a non-401 error, in the message and on the chained cause', async () => {
    setAdapter(async (config) => {
      seen.push(capture(config));
      throw httpError(config, 500, `upstream rejected ${TOKEN}`, { 'x-debug': TOKEN });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    const thrown = (await transkribusRequest('GET', '/collections').catch((e: unknown) => e)) as Error & {
      cause?: AxiosError;
    };

    expect(thrown.message).toBe('Transkribus API error 500: upstream rejected [REDACTED]');
    expect(thrown.cause).toBeInstanceOf(AxiosError);
    expect((thrown.cause?.response?.headers as Record<string, unknown>)['x-debug']).toBe('[REDACTED]');
    expect(surfaces(thrown)).not.toContain(TOKEN);
  });

  it('keeps the bearer through a 429 retry and still never logs in on the following 401', async () => {
    setAdapter(async (config) => {
      seen.push(capture(config));
      if (seen.length === 1) throw httpError(config, 429, '', { 'retry-after': '0' });
      // The 401 handler must decide from the header the request carried, not
      // from the environment: clearing the variable here would send a check that
      // reads the environment down the legacy re-login path.
      vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', undefined);
      throw httpError(config, 401, TOMCAT_401);
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    const thrown = (await transkribusRequest('GET', '/collections').catch((e: unknown) => e)) as Error;

    expect(thrown.message).toBe(TOKEN_REJECTED);
    expect(seen).toHaveLength(2);
    expect(logins()).toHaveLength(0);
    for (const request of seen) {
      expect(request.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.cookie).toBeUndefined();
    }
  });

  it.each([
    ['empty', ''],
    ['whitespace-only', '   '],
  ])('treats an %s token as unset: legacy login and cookie, no Authorization', async (_label, value) => {
    vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', value);
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', undefined);
    setAdapter(async (config) => {
      seen.push(capture(config));
      if (config.url === '/auth/login') return ok(config, { sessionId: 'fresh-session' });
      return ok(config, { ok: true });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    expect(await transkribusRequest('GET', '/collections')).toEqual({ ok: true });

    expect(logins()).toHaveLength(1);
    const call = seen.find((c) => c.url === '/collections')!;
    expect(call.cookie).toBe('JSESSIONID=fresh-session');
    expect(call.authorization).toBeUndefined();
  });

  it('leaves the cookie path unchanged without a token, and never borrows the Processing token', async () => {
    vi.stubEnv('TRANSKRIBUS_TRPSERVER_ACCESS_TOKEN', undefined);
    vi.stubEnv('TRANSKRIBUS_SESSION_ID', undefined);
    let protectedHits = 0;
    setAdapter(async (config) => {
      seen.push(capture(config));
      if (config.url === '/auth/login') return ok(config, { sessionId: `session-${logins().length}` });
      protectedHits++;
      if (protectedHits === 1) throw httpError(config, 401, TOMCAT_401);
      return ok(config, { ok: true });
    });

    const { transkribusRequest } = await import('../services/transkribus.js');
    expect(await transkribusRequest('GET', '/collections')).toEqual({ ok: true });

    // Cold-start login, then one re-login after the 401 — the existing behaviour.
    expect(logins()).toHaveLength(2);
    const calls = seen.filter((c) => c.url === '/collections');
    expect(calls.map((c) => c.cookie)).toEqual(['JSESSIONID=session-1', 'JSESSIONID=session-2']);
    for (const request of seen) expect(request.authorization).toBeUndefined();
  });
});
