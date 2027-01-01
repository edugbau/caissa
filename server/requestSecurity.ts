import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

/**
 * Returns true for loopback and private LAN / Tailscale IP ranges (RFC 1918,
 * RFC 6598 CGNAT/Tailscale, RFC 4193 IPv6 ULA, and IPv6 link-local).
 * Always rejects public internet addresses.
 */
export function isPrivateLanAddress(addr?: string | null): boolean {
  if (!addr) return false;
  let ip = addr.trim().toLowerCase();
  if (isLoopbackAddress(ip)) return true;

  // Strip IPv4-mapped IPv6 prefix (::ffff:192.168.1.10) and optional zone ID (%eth0)
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx >= 0) ip = ip.slice(0, zoneIdx);

  // IPv4 private ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 RFC 1918
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC 1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC 1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 Tailscale / CGNAT
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
    return false;
  }

  // IPv6 ULA (fc00::/7) and link-local (fe80::/10)
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true;
  return false;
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
  if (remoteAddress) {
    if (!allowLan && !isLoopbackAddress(remoteAddress)) {
      sendSecurityError(
        res,
        403,
        'Local host API is restricted to loopback. Set CAISSA_ALLOW_LAN_API=1 to opt in on a trusted LAN.'
      );
      return false;
    }
    if (allowLan && !isPrivateLanAddress(remoteAddress)) {
      sendSecurityError(
        res,
        403,
        'Public internet requests to local host API are forbidden.'
      );
      return false;
    }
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

function hasAgyFileTokenStorage(env: NodeJS.ProcessEnv, homeDir?: string): boolean {
  const candidates: string[] = [];
  if (env.AGY_HOME) {
    candidates.push(path.join(env.AGY_HOME, 'antigravity-oauth-token-unified'));
  }
  if (env.ANTIGRAVITY_HOME) {
    candidates.push(path.join(env.ANTIGRAVITY_HOME, 'antigravity-oauth-token-unified'));
  }
  const home = homeDir || env.HOME || os.homedir();
  if (home) {
    candidates.push(path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token-unified'));
  }
  for (const filePath of candidates) {
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size > 0) return true;
    } catch {
      // continue
    }
  }
  return false;
}

/**
 * Build a minimal allowlisted environment for spawned local CLI processes so
 * unrelated host secrets in `process.env` are never leaked into child processes.
 */
export function buildSafeCliEnv(
  pathList: string,
  opts: { baseEnv?: NodeJS.ProcessEnv; homeDir?: string } = {}
): NodeJS.ProcessEnv {
  const sourceEnv = opts.baseEnv ?? process.env;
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
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'DBUS_SESSION_BUS_ADDRESS',
    'GNOME_KEYRING_CONTROL',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
    'XDG_DATA_DIRS',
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
    'AGY_ACP_FORCE_FILE_STORAGE',
    'GOOGLE_APPLICATION_CREDENTIALS',
  ]);

  const env: NodeJS.ProcessEnv = {
    PATH: pathList,
    NO_COLOR: '1',
  };
  for (const [k, v] of Object.entries(sourceEnv)) {
    if (v !== undefined && allowExact.has(k)) {
      env[k] = v;
    }
  }

  // On headless Linux servers (SSH/tmux/systemd), `agy` stores its OAuth token in
  // `~/.gemini/antigravity-cli/antigravity-oauth-token-unified` instead of a desktop
  // keyring. Enable file token storage automatically when that token file exists and
  // the user has not explicitly configured `AGY_CLI_FORCE_FILE_TOKEN_STORAGE`.
  if (
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE === undefined &&
    hasAgyFileTokenStorage(env, opts.homeDir)
  ) {
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = '1';
  }

  return env;
}
