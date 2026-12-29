import {
  ProviderError,
  type HttpClient,
  type HttpRequestOptions,
  type HttpResponse,
  type ModulePermissions,
} from '@yeongdumusic/provider-sdk';

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 30000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_REQUESTS = 25;
const DEFAULT_MAX_CONCURRENT = 4;
const DEFAULT_MAX_RETRIES = 2;

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-emby-authorization',
]);

export function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return true;
  }
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
    if (a === 192 && b === 168) {
      return true;
    }
    if (a === 169 && b === 254) {
      return true;
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return true;
    }
  }

  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export type NetworkPolicy = {
  permissions: ModulePermissions;
  approvedServerOrigins?: readonly string[];
  allowHttpForApprovedServer?: boolean;
};

function matchesHostPattern(url: URL, rawPattern: string): boolean {
  const pattern = rawPattern.trim().toLowerCase();
  if (!pattern) {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  const hostWithPort = url.host.toLowerCase();

  if (pattern === '*') {
    return false;
  }
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1);
    return hostname.endsWith(suffix) && hostname !== pattern.slice(2);
  }
  if (pattern.includes(':')) {
    return hostWithPort === pattern;
  }
  return hostname === pattern;
}

export function assertUrlAllowed(rawUrl: string, policy: NetworkPolicy): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ProviderError('INVALID_RESPONSE', `올바르지 않은 URL입니다: ${rawUrl}`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ProviderError(
      'PERMISSION_DENIED',
      `허용되지 않는 프로토콜입니다: ${parsed.protocol}`,
    );
  }

  const netPerm = policy.permissions.network;
  if (!netPerm) {
    throw new ProviderError('PERMISSION_DENIED', '이 모듈은 네트워크 권한이 없습니다.');
  }

  const approvedOrigins = (policy.approvedServerOrigins ?? []).map((origin) => origin.toLowerCase());
  const isApprovedOrigin = approvedOrigins.includes(parsed.origin.toLowerCase());
  const allowedHosts = netPerm.allowedHosts ?? [];
  const matchesAllowedHost = allowedHosts.some((pattern) => matchesHostPattern(parsed, pattern));

  if (!isApprovedOrigin && !matchesAllowedHost) {
    throw new ProviderError(
      'PERMISSION_DENIED',
      `승인되지 않은 호스트 접근이 차단되었습니다: ${parsed.host}`,
    );
  }

  const isLocal = isLocalOrPrivateHost(parsed.hostname);
  if (isLocal && !netPerm.allowLocalNetwork) {
    throw new ProviderError(
      'PERMISSION_DENIED',
      `로컬/내부망 서버 접근 권한이 필요합니다: ${parsed.host}`,
    );
  }

  if (parsed.protocol === 'http:') {
    const httpPermitted = netPerm.allowHttp === true || (isApprovedOrigin && policy.allowHttpForApprovedServer);
    if (!httpPermitted) {
      throw new ProviderError(
        'PERMISSION_DENIED',
        `비암호화 HTTP 연결은 허용되지 않습니다: ${parsed.origin}`,
      );
    }
  }

  return parsed;
}

function appendQuery(
  url: URL,
  query: HttpRequestOptions['query'],
): URL {
  if (!query) {
    return url;
  }
  const next = new URL(url.toString());
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      next.searchParams.set(key, String(value));
    }
  }
  return next;
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_HEADERS.has(key.toLowerCase())) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new ProviderError(
      'RESOURCE_LIMIT',
      `응답 크기가 허용 한도(${maxBytes} bytes)를 초과했습니다.`,
    );
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    throw new ProviderError(
      'RESOURCE_LIMIT',
      `응답 크기가 허용 한도(${maxBytes} bytes)를 초과했습니다.`,
    );
  }
  return text;
}

export type ModuleHttpClientOptions = {
  policy: NetworkPolicy;
  injectAuth?: (url: URL, headers: Record<string, string>) => {
    headers: Record<string, string>;
    query?: Record<string, string>;
  };
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  maxRequests?: number;
  maxConcurrent?: number;
  maxResponseBytes?: number;
};

export function createModuleHttpClient(options: ModuleHttpClientOptions): HttpClient {
  const fetchFn = options.fetchImpl ?? fetch;
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
  const maxResponseBytes = options.maxResponseBytes ?? MAX_RESPONSE_BYTES;

  let requestCount = 0;
  let activeCount = 0;
  const waitQueue: (() => void)[] = [];

  async function acquireSlot(signal?: AbortSignal): Promise<void> {
    if (activeCount < maxConcurrent) {
      activeCount++;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = waitQueue.indexOf(wake);
        if (idx >= 0) {
          waitQueue.splice(idx, 1);
        }
        reject(new ProviderError('CANCELLED', '요청이 취소되었습니다.'));
      };
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        activeCount++;
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waitQueue.push(wake);
    });
  }

  function releaseSlot(): void {
    activeCount = Math.max(0, activeCount - 1);
    const next = waitQueue.shift();
    if (next) {
      next();
    }
  }

  return {
    async request<T = unknown>(req: HttpRequestOptions): Promise<HttpResponse<T>> {
      const method = req.method ?? 'GET';
      const timeoutMs = Math.max(
        1000,
        Math.min(MAX_TIMEOUT_MS, req.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      );
      const maxRetries = Math.max(0, Math.min(DEFAULT_MAX_RETRIES, req.maxRetries ?? 1));
      const approvedOrigins = (options.policy.approvedServerOrigins ?? []).map((o) =>
        o.toLowerCase(),
      );

      let initialUrl = assertUrlAllowed(req.url, options.policy);
      initialUrl = appendQuery(initialUrl, req.query);

      let headers: Record<string, string> = { ...(req.headers ?? {}) };
      if (options.injectAuth && approvedOrigins.includes(initialUrl.origin.toLowerCase())) {
        const injected = options.injectAuth(initialUrl, headers);
        headers = injected.headers;
        if (injected.query) {
          initialUrl = appendQuery(initialUrl, injected.query);
        }
      }

      let body: string | undefined;
      if (req.body !== undefined && method !== 'GET' && method !== 'HEAD') {
        if (typeof req.body === 'string') {
          body = req.body;
        } else {
          body = JSON.stringify(req.body);
        }
      }
      if (body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = 'application/json';
      }

      const linkedAbort = new AbortController();
      const abortFromCaller = () => linkedAbort.abort();
      options.signal?.addEventListener('abort', abortFromCaller, { once: true });
      req.signal?.addEventListener('abort', abortFromCaller, { once: true });

      if (options.signal?.aborted || req.signal?.aborted) {
        linkedAbort.abort();
      }

      let slotAcquired = false;
      try {
        if (linkedAbort.signal.aborted) {
          throw new ProviderError('CANCELLED', '요청이 취소되었습니다.');
        }

        await acquireSlot(linkedAbort.signal);
        slotAcquired = true;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          let currentUrl = initialUrl;
          let currentHeaders = { ...headers };
          let timedOut = false;

          const timer = setTimeout(() => {
            timedOut = true;
            linkedAbort.abort();
          }, timeoutMs);

          try {
            let finalResponse: Response | null = null;
            for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
              if (++requestCount > maxRequests) {
                throw new ProviderError(
                  'RESOURCE_LIMIT',
                  `요청 횟수가 허용 한도(${maxRequests})를 초과했습니다.`,
                );
              }
              const response = await fetchFn(currentUrl.toString(), {
                method,
                headers: currentHeaders,
                body,
                redirect: 'manual',
                signal: linkedAbort.signal,
              });

              const isRedirect = response.status >= 300 && response.status < 400;
              const location = response.headers.get('location');
              if (isRedirect && location) {
                if (hop === MAX_REDIRECTS) {
                  throw new ProviderError('NETWORK_ERROR', '리다이렉트 횟수가 한도를 초과했습니다.');
                }
                const nextRawUrl = new URL(location, currentUrl).toString();
                const nextUrl = assertUrlAllowed(nextRawUrl, options.policy);
                if (nextUrl.origin.toLowerCase() !== currentUrl.origin.toLowerCase()) {
                  currentHeaders = stripSensitiveHeaders(currentHeaders);
                }
                currentUrl = nextUrl;
                continue;
              }
              finalResponse = response;
              break;
            }

            if (!finalResponse) {
              throw new ProviderError('NETWORK_ERROR', '응답을 받지 못했습니다.');
            }

            const shouldRetry =
              attempt < maxRetries &&
              (finalResponse.status === 429 ||
                finalResponse.status === 502 ||
                finalResponse.status === 503 ||
                finalResponse.status === 504);
            if (shouldRetry) {
              continue;
            }

            const text = await readBoundedText(finalResponse, maxResponseBytes);
            let data: unknown = text;
            if ((req.responseType ?? 'json') === 'json' && text.length > 0) {
              try {
                data = JSON.parse(text);
              } catch {
                if (finalResponse.ok) {
                  throw new ProviderError('INVALID_RESPONSE', '응답 JSON을 해석할 수 없습니다.');
                }
              }
            }

            return {
              ok: finalResponse.ok,
              status: finalResponse.status,
              url: currentUrl.toString(),
              headers: headersToRecord(finalResponse.headers),
              data: data as T,
              text,
            };
          } catch (cause) {
            if (cause instanceof ProviderError) {
              throw cause;
            }
            if (timedOut) {
              throw new ProviderError('TIMEOUT', '요청 시간이 초과되었습니다.', { retryable: true });
            }
            if (linkedAbort.signal.aborted) {
              throw new ProviderError('CANCELLED', '요청이 취소되었습니다.');
            }
            if (attempt < maxRetries) {
              continue;
            }
            throw new ProviderError(
              'NETWORK_ERROR',
              cause instanceof Error ? cause.message : '네트워크 요청에 실패했습니다.',
              { retryable: true },
            );
          } finally {
            clearTimeout(timer);
          }
        }
        throw new ProviderError('NETWORK_ERROR', '네트워크 요청에 실패했습니다.');
      } finally {
        if (slotAcquired) {
          releaseSlot();
        }
        options.signal?.removeEventListener('abort', abortFromCaller);
        req.signal?.removeEventListener('abort', abortFromCaller);
      }
    },
  };
}
