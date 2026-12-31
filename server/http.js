/** An error that is safe to show to the user. `log` is written to the server log only. */
export class HttpError extends Error {
  constructor(status, code, message, { log, ...details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.log = log;
  }
}

export function json(data, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

/** Reads the raw body, refusing anything larger than `limit` bytes. */
export async function readBody(request, limit) {
  const tooLarge = () => new HttpError(413, 'too_large', 'That request is too large.');
  if (Number(request.headers.get('content-length')) > limit) throw tooLarge();
  if (!request.body) return Buffer.alloc(0);

  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request, limit) {
  // Requiring JSON also stops plain HTML forms on other sites from posting here.
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    throw new HttpError(415, 'json_required', 'Send this request as JSON.');
  }
  const body = await readBody(request, limit);
  let value;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_json', 'That request could not be read.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'bad_json', 'That request could not be read.');
  }
  return value;
}

export function readCookie(request, name) {
  for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
    const split = pair.indexOf('=');
    if (split > 0 && pair.slice(0, split).trim() === name) return pair.slice(split + 1).trim();
  }
  return '';
}

export function clientIp(request) {
  // Vercel sets both headers itself, so visitors cannot fake them there.
  return (
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    'unknown'
  );
}

/** Turns [['GET /lists/:id', handler, options], ...] into a matcher. */
export function createRouter(definitions) {
  const routes = definitions.map(([signature, handler, options = {}]) => {
    const [method, pattern] = signature.split(' ');
    const names = [];
    const source = pattern.replace(/:(\w+)/g, (_, name) => {
      names.push(name);
      return '([^/]+)';
    });
    return { method, handler, options, names, regex: new RegExp(`^${source}$`) };
  });

  return (method, path) => {
    let pathExists = false;
    for (const route of routes) {
      const match = route.regex.exec(path);
      if (!match) continue;
      pathExists = true;
      if (route.method !== method) continue;
      const params = Object.fromEntries(route.names.map((name, i) => [name, match[i + 1]]));
      return { ...route, params };
    }
    throw pathExists
      ? new HttpError(405, 'method_not_allowed', 'That action is not supported here.')
      : new HttpError(404, 'not_found', 'Not found.');
  };
}
