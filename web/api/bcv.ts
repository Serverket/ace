/**
 * Vercel Serverless Function — BCV official rates via site scrape.
 *
 * Why a scrape: on weekends DolarAPI lags behind (still serving Friday's
 * rate) while bcv.org.ve already publishes the rate effective for Monday
 * ("Fecha Valor"). The browser can't call bcv.org.ve directly — no CORS
 * headers AND a broken TLS certificate chain — so we scrape server-side
 * with relaxed TLS verification.
 */

import https from 'https';

const BCV_URL = 'https://www.bcv.org.ve';
const TIMEOUT_MS = 10_000;

const insecureAgent = new https.Agent({ rejectUnauthorized: false });

function fetchBcvHtml(): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      BCV_URL,
      { agent: insecureAgent, headers: { 'User-Agent': 'Mozilla/5.0' } },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve(body));
      }
    );
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('BCV timeout')));
    req.on('error', reject);
  });
}

// Rate block: <div id="dolar"> ... <strong>849,56400000</strong>
// Decimal comma is REQUIRED — otherwise we'd capture "04" from the
// dollar-04_2.png icon name. Thousand separators ("1.234,56") allowed.
function parseRate(html: string, blockId: 'dolar' | 'euro'): number | null {
  const block = html.match(new RegExp(`id="${blockId}"([\\s\\S]*?)</div>\\s*</div>`));
  const num = block?.[1]?.match(/([\d.]+,\d+)/);
  if (!num) return null;
  const value = parseFloat(num[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

// <span ... content="2026-09-21T00:00:00-04:00">Lunes, 21 Septiembre 2026</span>
function parseFechaValor(html: string): string | null {
  const m = html.match(/Fecha Valor[\s\S]{0,300}?content="([^"]+)"/);
  return m?.[1] ?? null;
}

export default async function handler(_req: any, res: any) {
  try {
    const html = await fetchBcvHtml();
    const usd = parseRate(html, 'dolar');
    const eur = parseRate(html, 'euro');
    const fechaValor = parseFechaValor(html);

    if (usd !== null && eur !== null) {
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=60');
      return res.status(200).json({ usd, eur, fechaValor, source: 'bcv.org.ve' });
    }
    return res.status(502).json({ error: 'BCV page structure changed — no rates parsed' });
  } catch {
    return res.status(502).json({ error: 'BCV upstream request failed' });
  }
}
