export class CoinStatsApiError extends Error {
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'CoinStatsApiError';
    this.status = status;
    this.details = details;
  }
}

export interface CoinStatsClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Server-side CoinStats REST client.
 * The API key is read from the server environment and is never returned to callers.
 */
export class CoinStatsClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CoinStatsClientOptions = {}) {
    this.apiKey = (options.apiKey ?? process.env.COINSTATS_API_KEY ?? '').trim();
    this.baseUrl = (options.baseUrl ?? 'https://api.coinstats.app/v1').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  async get<T>(path: string, query?: Record<string, string | number | boolean | undefined>): Promise<T> {
    if (!this.isConfigured()) {
      throw new CoinStatsApiError('La clé API CoinStats (COINSTATS_API_KEY) n’est pas configurée.', 503);
    }
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new Error('Chemin CoinStats invalide.');
    }

    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-API-KEY': this.apiKey,
        },
        signal: controller.signal,
      });

      const text = await response.text();
      let payload: unknown = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          throw new CoinStatsApiError('Réponse JSON CoinStats invalide.', response.status);
        }
      }

      if (!response.ok) {
        throw new CoinStatsApiError(
          `CoinStats a répondu HTTP ${response.status}.`,
          response.status,
          payload
        );
      }
      return payload as T;
    } catch (error) {
      if (error instanceof CoinStatsApiError) throw error;
      if (controller.signal.aborted) {
        throw new CoinStatsApiError('Délai dépassé lors de la requête CoinStats.', 504);
      }
      throw new CoinStatsApiError(
        error instanceof Error ? error.message : 'Erreur réseau CoinStats.',
        502
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const coinStatsClient = new CoinStatsClient();
