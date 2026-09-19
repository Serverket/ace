import { useState, useEffect, useMemo } from 'react';
import { _XOR_KEY, decodeX } from '../lib/cipher';
import { isBcvWeekend, rateEffectiveTag } from '../lib/bcvWeekend';

// Obfuscated endpoints (XOR arrays) to guarantee 0 static string exposure
const _E1 = [59,71,6,6,64,72,68,28,2,36,109,33,48,94,81,64,87,81,58,29,17,25,94,93,29,2,91,37,44,41,62,64,85,65];
const _E2 = [59,71,6,6,64,72,68,28,2,36,109,33,48,94,81,64,87,81,58,29,17,25,94,93,29,2,91,36,54,55,48,65,31,93,80,72,48,90,19,26];
const _E3 = [59,71,6,6,64,72,68,28,21,49,42,107,38,83,84,91,89,15,58,92,93,28,64,29,5,28,2,36,48]; // Yadio Binance P2P

export interface RateItem {
  id: string;
  name: string;
  shortName: string;
  sourceDesc: string;
  badgeColor: string;
  glowColor: string;
  borderAccent: string;
  symbol: string;
  currencyUnit: string;
  value: number | null;
  change24h?: string;
  rateDate?: string;
}

const INITIAL_RATES: RateItem[] = [
  {
    id: 'bcv',
    name: 'BCV Dólar',
    shortName: 'BCV $',
    sourceDesc: 'Banco Central de Venezuela Oficial',
    badgeColor: 'bg-gradient-to-br from-yellow-400 via-amber-500 to-orange-500',
    glowColor: 'shadow-amber-500/10',
    borderAccent: 'border-amber-500/20',
    symbol: '$',
    currencyUnit: 'USD',
    value: null,
  },
  {
    id: 'euro',
    name: 'BCV Euro',
    shortName: 'BCV €',
    sourceDesc: 'Banco Central de Venezuela Oficial',
    badgeColor: 'bg-gradient-to-br from-orange-400 via-rose-500 to-pink-600',
    glowColor: 'shadow-rose-500/10',
    borderAccent: 'border-rose-500/20',
    symbol: '€',
    currencyUnit: 'EUR',
    value: null,
  },
  {
    id: 'binance',
    name: 'Binance P2P',
    shortName: 'Binance $',
    sourceDesc: 'Promedio Top 10 USDT/VES',
    badgeColor: 'bg-gradient-to-br from-yellow-300 via-yellow-500 to-amber-600',
    glowColor: 'shadow-yellow-500/10',
    borderAccent: 'border-yellow-500/20',
    symbol: '$',
    currencyUnit: 'USDT',
    value: null,
  },
];

export function useRates() {
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rates, setRates] = useState<RateItem[]>(INITIAL_RATES);
  // 60s tick re-derives effective-date tags across midnight without reload.
  const [tagNow, setTagNow] = useState<Date>(() => new Date());

  useEffect(() => {
    let wasWeekend = isBcvWeekend();
    const tick = window.setInterval(() => {
      setTagNow(new Date());
      // Friday → Saturday transition while open: pull the Monday rate
      const wk = isBcvWeekend();
      if (wk && !wasWeekend) fetchRates();
      wasWeekend = wk;
    }, 60_000);
    return () => window.clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchRates = async () => {
    setRefreshing(true);
    try {
      // Runtime decryption of XOR endpoints (Zero Static Exposure)
      const urlDolares = decodeX(_E1, _XOR_KEY);
      const urlEuros = decodeX(_E2, _XOR_KEY);
      const urlYadio = decodeX(_E3, _XOR_KEY);

      const [resDolares, resEuros, resYadio, resBinance, resBcv] = await Promise.all([
        fetch(urlDolares).then((r) => r.json()).catch(() => []),
        fetch(urlEuros).then((r) => r.json()).catch(() => ({})),
        fetch(urlYadio).then((r) => r.json()).catch(() => ({})),
        // Same-origin serverless proxy: real top-10 USDT/VES sell average.
        // Browser can't call p2p.binance.com directly (no CORS headers).
        fetch('/api/binance', { signal: AbortSignal.timeout(8000) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        // Weekend window: DolarAPI lags (still Friday's rate) while
        // bcv.org.ve already published Monday's — scrape it server-side.
        isBcvWeekend()
          ? fetch('/api/bcv', { signal: AbortSignal.timeout(10000) })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const bcvEntry = resDolares.find((r: any) => r.fuente === 'oficial');
      let bcv = bcvEntry?.promedio || null;
      let bcvDate = bcvEntry?.fechaActualizacion;
      let euro = resEuros?.promedio || null;
      let euroDate = resEuros?.fechaActualizacion;

      // BCV scrape wins on weekends: it carries the true Monday rate.
      // Per-field override — a partial scrape (USD only) still helps.
      if (resBcv?.usd) {
        bcv = resBcv.usd;
        bcvDate = resBcv.fechaValor ?? bcvDate;
      }
      if (resBcv?.eur) {
        euro = resBcv.eur;
        euroDate = resBcv.fechaValor ?? euroDate;
      }

      // Priority: our Binance proxy (top-10 avg, same as ace.py) -> Yadio
      let binance = resBinance?.rate || resYadio?.VES?.rate_p2p || null;
      if (binance) binance = Number(binance.toFixed(2));

      setRates([
        {
          id: 'bcv',
          name: 'BCV Dólar',
          shortName: 'BCV $',
          sourceDesc: 'Tasa Oficial Banco Central',
          badgeColor: 'bg-gradient-to-br from-yellow-400 via-amber-500 to-orange-500',
          glowColor: 'shadow-amber-500/20',
          borderAccent: 'hover:border-amber-400',
          symbol: '$',
          currencyUnit: 'USD',
          value: bcv,
          rateDate: bcvDate,
        },
        {
          id: 'euro',
          name: 'BCV Euro',
          shortName: 'BCV €',
          sourceDesc: 'Tasa Oficial Banco Central',
          badgeColor: 'bg-gradient-to-br from-orange-400 via-rose-500 to-pink-600',
          glowColor: 'shadow-rose-500/20',
          borderAccent: 'hover:border-rose-400',
          symbol: '€',
          currencyUnit: 'EUR',
          value: euro,
          rateDate: euroDate,
        },
        {
          id: 'binance',
          name: 'Binance P2P',
          shortName: 'Binance $',
          sourceDesc: 'Promedio Top 10 Sell P2P',
          badgeColor: 'bg-gradient-to-br from-yellow-300 via-yellow-500 to-amber-600',
          glowColor: 'shadow-yellow-500/20',
          borderAccent: 'hover:border-yellow-400',
          symbol: '$',
          currencyUnit: 'USDT',
          value: binance,
        },
      ]);

      const now = new Date();
      setLastUpdated(now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      console.error("Failed to fetch rates securely.", err);
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      if (!ignore) {
        await fetchRates();
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, []);

  const formatPrice = (val: number | null) => {
    if (val === null) return "**.**";
    return val.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const handleCopyRate = (rate: RateItem) => {
    if (!rate.value) return;
    const text = `${rate.shortName}: ${formatPrice(rate.value)} Bs`;
    navigator.clipboard?.writeText?.(text);
    setCopiedId(rate.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Calculate Brecha Cambiaria (Spread) between Binance P2P and BCV
  const bcvRate = rates.find((r) => r.id === 'bcv')?.value;
  const eurRate = rates.find((r) => r.id === 'euro')?.value;
  const binanceRate = rates.find((r) => r.id === 'binance')?.value;

  const spreadData = useMemo(() => {
    if (!bcvRate || !binanceRate) return null;
    const diffBs = binanceRate - bcvRate;
    const diffPercent = (diffBs / bcvRate) * 100;
    const signed = (n: number, dec: number) => (n >= 0 ? '+' : '') + n.toFixed(dec);
    return {
      diffBs: signed(diffBs, 2),
      diffPercent: signed(diffPercent, 1),
    };
  }, [bcvRate, binanceRate]);

  // Tag derived from the rate's OWN effective date — "LUNES 21/09" when
  // the BCV scrape delivers Monday data, honest "VIE" if it stays stale.
  const weekendTag = useMemo(
    () => rateEffectiveTag(rates.find((r) => r.id === 'bcv')?.rateDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rates, tagNow],
  );

  return {
    rates,
    refreshing,
    lastUpdated,
    copiedId,
    fetchRates,
    formatPrice,
    handleCopyRate,
    spreadData,
    weekendTag,
    bcvRate,
    eurRate,
    binanceRate,
  };
}
