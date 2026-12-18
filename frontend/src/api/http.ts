export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  baseMessage: string;

  constructor(message: string, status = 0, code = '', details?: unknown, baseMessage?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.baseMessage = baseMessage ?? message;
  }
}

export const API_BASE = '/api';

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  let url = `${API_BASE}${path}`;
  if (query) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    });
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

export function extractErrorMessage(body: unknown): string | null {
  if (body === null || body === undefined) return null;
  if (typeof body === 'string') return body.trim() || null;
  if (typeof body === 'object') {
    const b = body as Record<string, unknown>;
    if (b.error && typeof b.error === 'object') {
      const e = b.error as Record<string, unknown>;
      if (typeof e.message === 'string' && e.message.trim()) return e.message.trim();
    }
    for (const key of ['message', 'msg', 'detail']) {
      const v = b[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  }
  return null;
}

function buildApiError(status: number, body: unknown): ApiError {
  let code = '';
  let baseMessage = '';
  let details: unknown;
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    const err = b.error;
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      code = typeof e.code === 'string' ? e.code : '';
      baseMessage = typeof e.message === 'string' ? e.message : '';
      details = e.details;
    }
  }
  if (!baseMessage) baseMessage = extractErrorMessage(body) || `请求失败（HTTP ${status}）`;
  let message = baseMessage;
  if (Array.isArray(details) && details.length > 0) {
    const parts: string[] = [];
    for (const d of details.slice(0, 3)) {
      if (d && typeof d === 'object') {
        const item = d as Record<string, unknown>;
        const path = typeof item.path === 'string' ? item.path : typeof item.field === 'string' ? item.field : '';
        const msg = typeof item.message === 'string' ? item.message : '';
        if (path && msg) parts.push(`${path}：${msg}`);
        else if (msg || path) parts.push(msg || path);
      } else if (typeof d === 'string') {
        parts.push(d);
      }
    }
    if (parts.length > 0) {
      message = `${baseMessage}（${parts.join('；')}${details.length > 3 ? ` 等 ${details.length} 处` : ''}）`;
    }
  }
  return new ApiError(message, status, code, details, baseMessage);
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = buildUrl(path, options.query);
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (typeof options.body === 'string' || options.body instanceof Blob || options.body instanceof FormData) {
      body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }

  let res: Response;
  try {
    res = await fetch(url, { method: options.method ?? 'GET', headers, body, signal: options.signal });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new ApiError('无法连接本地后端服务，请确认服务已在 127.0.0.1:8787 启动。', 0, 'NETWORK_ERROR');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let parsed: unknown = text;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    throw buildApiError(res.status, parsed);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

export function unwrapEntity<T>(raw: unknown): T {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    if ('data' in r) {
      return r.data as T;
    }
  }
  return raw as T;
}

export function unwrapList<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    for (const key of ['items', 'list', 'results', 'records', 'rows']) {
      const v = r[key];
      if (Array.isArray(v)) return v as T[];
    }
    if (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) {
      const d = r.data as Record<string, unknown>;
      for (const key of ['items', 'list', 'results', 'records', 'rows']) {
        const v = d[key];
        if (Array.isArray(v)) return v as T[];
      }
    }
  }
  return [];
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8[1].trim();
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  if (plain?.[1]) return plain[1].trim();
  return null;
}

export async function apiDownload(
  path: string,
  fallbackName: string,
  onFile: (blob: Blob, filename: string) => void,
): Promise<string> {
  const url = buildUrl(path);
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET' });
  } catch {
    throw new ApiError('无法连接本地后端服务，请确认服务已在 127.0.0.1:8787 启动。', 0, 'NETWORK_ERROR');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let parsed: unknown = text;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    throw buildApiError(res.status, parsed);
  }
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get('content-disposition')) || fallbackName;
  onFile(blob, filename);
  return filename;
}
