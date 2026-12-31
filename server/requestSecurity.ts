import type { IncomingMessage, ServerResponse } from 'node:http';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const SAFE_MODEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/;

export class HttpBodyError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpBodyError';
    this.status = status;
  }
}

export function isLoopbackAddress(addr?: string | null): boolean {
  if (!addr) return false;
  return LOOPBACK_IPS.has(addr.trim());
}

function extractHostWithoutPort(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    return end > 0 ? trimmed.slice(0, end + 1) : trimmed;
  }
  const colonIdx = trimmed.indexOf(':');
  return colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

export function isValidModelId(model: string): boolean {
  const trimmed = model.trim();
  if (!trimmed || trimmed === 'default') return true;
  if (trimmed.startsWith('-')) return false;
  return SAFE_MODEL_ID_RE.test(trimmed);
}

export interface LocalApiGuardOptions {
  requireJsonBody?: boolean;
  allowLan?: boolean;
}

/**
 * Protect local host APIs (`/api/local-cli/*` and `/api/notebook/*`) against:
 * 1. Unauthenticated LAN access (loopback-only unless `CAISSA_ALLOW_LAN_API=1`)
 * 2. DNS rebinding (`Host` must be loopback unless LAN mode is explicitly enabled)
 * 3. Cross-site CSRF / simple-request `text/plain` POSTs (`Sec-Fetch-Site`, `Origin`, `Content-Type`)
 */
export function verifyLocalApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  opts: LocalApiGuardOptions = {}
): boolean {
  const allowLan = opts.allowLan ?? process.env.CAISSA_ALLOW_LAN_API === '1';

  const remoteAddress = req.socket?.remoteAddress;
  if (!allowLan && remoteAddress && !isLoopbackAddress(remoteAddress)) {
    sendSecurityError(
      res,
      403,
      'Local host API is restricted to loopback. Set CAISSA_ALLOW_LAN_API=1 to opt in on a trusted LAN.'
    );
    return false;
  }

  const hostHeader = typeof req.headers?.host === 'string' ? req.headers.host : '';
  if (!allowLan && hostHeader) {
    const hostname = extractHostWithoutPort(hostHeader);
    if (!LOOPBACK_HOSTNAMES.has(hostname)) {
      sendSecurityError(res, 403, 'Rejected non-loopback Host header.');
      return false;
    }
  }

  const secFetchSite =
    typeof req.headers?.['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].trim().toLowerCase()
      : '';
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    sendSecurityError(res, 403, 'Cross-site requests to local API are forbidden.');
    return false;
  }

  const originHeader =
    typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader) {
    try {
      const originUrl = new URL(originHeader);
      if (hostHeader && originUrl.host.toLowerCase() !== hostHeader.trim().toLowerCase()) {
        sendSecurityError(res, 403, 'Cross-origin requests to local API are forbidden.');
        return false;
      }
      if (!allowLan && !LOOPBACK_HOSTNAMES.has(originUrl.hostname.toLowerCase())) {
        sendSecurityError(res, 403, 'Non-loopback Origin rejected.');
        return false;
      }
    } catch {
      sendSecurityError(res, 403, 'Malformed Origin header.');
      return false;
    }
  }

  if (opts.requireJsonBody) {
    const contentType =
      typeof req.headers?.['content-type'] === 'string'
        ? req.headers['content-type'].trim().toLowerCase()
        : '';
    if (!contentType.startsWith('application/json')) {
      sendSecurityError(res, 415, 'Content-Type must be application/json.');
      return false;
    }
  }

  return true;
}

function sendSecurityError(res: ServerResponse, status: number, error: string) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error }));
}

/**
 * Safely read and parse a JSON body with strict UTF-8 byte-length bounding.
 * Immediately detaches listeners and destroys the request stream on overflow (413).
 */
export function readBoundedJsonBody<T>(req: IncomingMessage, maxBytes: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        if (typeof req.destroy === 'function') {
          req.destroy();
        }
        fail(new HttpBodyError(413, 'Request body too large'));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      try {
        resolve(raw ? (JSON.parse(raw) as T) : ({} as T));
      } catch {
        reject(new HttpBodyError(400, 'Invalid JSON body'));
      }
    };

    const onError = (err: Error) => {
      fail(new HttpBodyError(400, err.message || 'Stream error'));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

/**
 * Build a minimal allowlisted environment for spawned local CLI processes so
 * unrelated host secrets in `process.env` are never leaked into child processes.
 */
export function buildSafeCliEnv(pathList: string): NodeJS.ProcessEnv {
  const allowExact = new Set([
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TERM',
    'TMPDIR',
    'TMP',
    'TEMP',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_CACHE_HOME',
    'XDG_STATE_HOME',
    'XDG_RUNTIME_DIR',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'no_proxy',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'NODE_EXTRA_CA_CERTS',
    'CLAUDE_CONFIG_DIR',
    'CODEX_HOME',
    'GEMINI_CLI_HOME',
    'ANTIGRAVITY_HOME',
    'AGY_HOME',
    'AGY_CLI_FORCE_FILE_TOKEN_STORAGE',
    'GOOGLE_APPLICATION_CREDENTIALS',
  ]);

  const env: NodeJS.ProcessEnv = {
    PATH: pathList,
    NO_COLOR: '1',
  };
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && allowExact.has(k)) {
      env[k] = v;
    }
  }
  return env;
}
