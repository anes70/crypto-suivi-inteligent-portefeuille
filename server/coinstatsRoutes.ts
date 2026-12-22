import { Router, type Request, type Response } from 'express';
import { CoinStatsApiError, coinStatsClient } from './coinstatsClient';

function sendCoinStatsError(res: Response, error: unknown): void {
  if (error instanceof CoinStatsApiError) {
    const status = error.status === 401 || error.status === 403 ? 502
      : error.status === 429 ? 429
      : error.status >= 500 ? 502
      : error.status;
    res.status(status).json({
      error: status === 429
        ? 'Limite CoinStats atteinte. Réessaie plus tard.'
        : error.status === 503
          ? error.message
          : 'Le service CoinStats est temporairement indisponible.',
      providerStatus: error.status,
    });
    return;
  }
  res.status(502).json({ error: 'Impossible de contacter CoinStats.' });
}

function readBoundedInt(value: unknown, fallback: number, min: number, max: number): number | null {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function readWalletQuery(req: Request): { address: string; blockchain?: string } | null {
  const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  const blockchain = typeof req.query.blockchain === 'string' ? req.query.blockchain.trim() : undefined;
  if (address.length < 3 || address.length > 128 || /\s/.test(address)) return null;
  if (blockchain && (!/^[a-zA-Z0-9,-]{2,160}$/.test(blockchain) || blockchain.includes('..'))) return null;
  return { address, ...(blockchain ? { blockchain } : {}) };
}

export function createCoinStatsRouter(): Router {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json({ configured: coinStatsClient.isConfigured() });
  });

  router.get('/coins', async (req, res) => {
    const limit = readBoundedInt(req.query.limit, 20, 1, 100);
    const page = readBoundedInt(req.query.page, 1, 1, 10_000);
    if (limit === null || page === null) {
      res.status(400).json({ error: 'Paramètres de pagination invalides.' });
      return;
    }
    const name = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 80) : undefined;
    const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().slice(0, 20) : undefined;
    const currency = typeof req.query.currency === 'string' && /^[A-Z]{3,5}$/.test(req.query.currency)
      ? req.query.currency
      : 'USD';

    try {
      const data = await coinStatsClient.get('/coins', { limit, page, name, symbol, currency });
      res.json(data);
    } catch (error) {
      sendCoinStatsError(res, error);
    }
  });

  router.get('/wallet/balance', async (req, res) => {
    const wallet = readWalletQuery(req);
    if (!wallet) {
      res.status(400).json({ error: 'Adresse de portefeuille ou réseau invalide.' });
      return;
    }
    try {
      const data = await coinStatsClient.get('/wallet/balance', wallet);
      res.json(data);
    } catch (error) {
      sendCoinStatsError(res, error);
    }
  });

  router.get('/wallet/defi', async (req, res) => {
    const wallet = readWalletQuery(req);
    if (!wallet) {
      res.status(400).json({ error: 'Adresse de portefeuille ou réseau invalide.' });
      return;
    }
    try {
      const data = await coinStatsClient.get('/wallet/defi', wallet);
      res.json(data);
    } catch (error) {
      sendCoinStatsError(res, error);
    }
  });

  return router;
}
