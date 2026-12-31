/* US Stocks and Municipal Bonds tabs. Uses the app's existing FRED, fetch, and chart helpers. */

window.usStocksDataLoaded = false;
window.muniDataLoaded = false;

const MT_CBOE = 'https://cdn-api.cboe.com/api/global/us_indices/daily_prices';
const MT_HOM = 'https://historyofmarket.com/api';

function mtEl(id) {
    return document.getElementById(id);
}

function mtSet(id, text) {
    const el = mtEl(id);
    if (el) el.textContent = text == null || text === '' ? '--' : String(text);
}

function mtHtml(id, html) {
    const el = mtEl(id);
    if (el) el.innerHTML = html;
}

function mtNum(value) {
    return value !== null && value !== undefined && Number.isFinite(Number(value));
}

function mtFmt(value, digits = 2, suffix = '') {
    if (!mtNum(value)) return '--';
    return Number(value).toFixed(digits) + suffix;
}

function mtFmtSigned(value, digits = 2, suffix = '') {
    if (!mtNum(value)) return '--';
    const n = Number(value);
    return (n > 0 ? '+' : '') + n.toFixed(digits) + suffix;
}

function mtPct(value, digits = 1) {
    return mtFmt(value, digits, '%');
}

function mtLast(series) {
    if (!series || !series.length) return null;
    return series[series.length - 1];
}

function mtLastValue(series) {
    const row = mtLast(series);
    return row && mtNum(row.value) ? Number(row.value) : null;
}

function mtValues(series) {
    return (series || []).map(row => Number(row.value)).filter(v => Number.isFinite(v));
}

function mtPercentile(series, value) {
    if (!mtNum(value) || typeof percentileRank !== 'function') return null;
    return percentileRank(mtValues(series), Number(value));
}

function mtFindOnOrBefore(series, dateStr) {
    if (!series || !series.length || !dateStr) return null;
    if (typeof asOfObservation === 'function') return asOfObservation(series, dateStr);
    let best = null;
    for (const row of series) {
        if (row.date <= dateStr) best = row;
        else break;
    }
    return best;
}

function mtLookback(series, days) {
    const last = mtLast(series);
    if (!last) return null;
    const target = new Date(last.date + 'T00:00:00');
    target.setDate(target.getDate() - days);
    const iso = target.toISOString().slice(0, 10);
    return mtFindOnOrBefore(series, iso);
}

function mtReturn(series, days) {
    const last = mtLast(series);
    const prev = mtLookback(series, days);
    if (!last || !prev || !prev.value) return null;
    return ((last.value - prev.value) / prev.value) * 100;
}

function mtYtdReturn(series) {
    const last = mtLast(series);
    if (!last) return null;
    const year = String(last.date).slice(0, 4);
    const first = (series || []).find(row => String(row.date).slice(0, 4) === year);
    if (!first || !first.value) return null;
    return ((last.value - first.value) / first.value) * 100;
}

function mtSma(series, window) {
    if (!series || series.length < window) return null;
    let sum = 0;
    for (let i = series.length - window; i < series.length; i++) sum += series[i].value;
    return sum / window;
}

function mtVsSma(series, window) {
    const last = mtLastValue(series);
    const avg = mtSma(series, window);
    if (!mtNum(last) || !mtNum(avg) || avg === 0) return null;
    return ((last - avg) / avg) * 100;
}

function mtDrawdown(series, days) {
    const last = mtLast(series);
    if (!last) return null;
    const start = mtLookback(series, days);
    const startDate = start ? start.date : series[0].date;
    let peak = -Infinity;
    for (const row of series) {
        if (row.date < startDate) continue;
        if (row.value > peak) peak = row.value;
    }
    if (!Number.isFinite(peak) || peak <= 0) return null;
    return ((last.value - peak) / peak) * 100;
}

function mtRelativeReturn(a, b, days) {
    const ra = mtReturn(a, days);
    const rb = mtReturn(b, days);
    if (!mtNum(ra) || !mtNum(rb)) return null;
    return ra - rb;
}

function mtDownsample(series, maxPoints = 260) {
    if (!series || series.length <= maxPoints) return series || [];
    const step = Math.ceil(series.length / maxPoints);
    const out = [];
    for (let i = 0; i < series.length; i += step) out.push(series[i]);
    const last = series[series.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
}

function mtAlign(seriesA, seriesB) {
    const mapB = new Map((seriesB || []).map(row => [row.date, row.value]));
    const labels = [];
    const a = [];
    const b = [];
    (seriesA || []).forEach(row => {
        if (!mapB.has(row.date)) return;
        labels.push(row.date);
        a.push(row.value);
        b.push(mapB.get(row.date));
    });
    return { labels, a, b };
}

function mtMean(series) {
    const vals = mtValues(series);
    if (!vals.length) return null;
    return vals.reduce((sum, value) => sum + value, 0) / vals.length;
}

function mtRatioAsOf(numer, denom, scale = 1) {
    const out = [];
    (numer || []).forEach(row => {
        const other = mtFindOnOrBefore(denom, row.date);
        if (!other || !mtNum(other.value) || !other.value || !mtNum(row.value)) return;
        out.push({ date: row.date, value: (Number(row.value) / Number(other.value)) * scale });
    });
    return out;
}

function mtPriceRatio(seriesA, seriesB) {
    const aligned = mtAlign(seriesA, seriesB);
    const out = [];
    aligned.labels.forEach((date, i) => {
        if (!mtNum(aligned.a[i]) || !mtNum(aligned.b[i]) || !aligned.b[i]) return;
        out.push({ date, value: aligned.a[i] / aligned.b[i] });
    });
    if (out.length) return out;
    return mtRatioAsOf(seriesA, seriesB, 1);
}

function mtToneClass(tone) {
    if (tone === 'good') return 'text-green-400';
    if (tone === 'bad') return 'text-red-400';
    if (tone === 'watch') return 'text-yellow-400';
    return 'text-white';
}

function mtSetTone(id, label, tone) {
    const el = mtEl(id);
    if (!el) return;
    el.textContent = label || '--';
    el.className = 'text-lg font-bold mb-1 ' + mtToneClass(tone);
}

function mtFillList(id, items) {
    const el = mtEl(id);
    if (!el) return;
    if (!items || !items.length) {
        el.innerHTML = '<li>No clear reading from the loaded series.</li>';
        return;
    }
    el.innerHTML = items.map(item => `<li>${item}</li>`).join('');
}

function mtClearChart(canvasId) {
    const canvas = mtEl(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const existing = Chart.getChart(canvas);
    if (existing) existing.destroy();
}

function mtChart(canvasId, labels, datasets) {
    const canvas = mtEl(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const existing = Chart.getChart(canvas);
    if (existing) existing.destroy();
    new Chart(canvas, {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: '#9ca3af', font: { size: 10 }, boxWidth: 12, padding: 8 } }
            },
            scales: {
                x: {
                    ticks: { color: '#9ca3af', maxTicksLimit: 8, font: { size: 9 } },
                    grid: { color: 'rgba(156, 163, 175, 0.1)' }
                },
                y: {
                    ticks: { color: '#9ca3af', font: { size: 9 } },
                    grid: { color: 'rgba(156, 163, 175, 0.1)' }
                }
            }
        }
    });
}

function mtLine(label, data, color, fill = false) {
    return {
        label,
        data,
        borderColor: color,
        backgroundColor: fill ? color + '22' : 'transparent',
        borderWidth: 2,
        fill,
        pointRadius: 0,
        pointHoverRadius: 0,
        tension: 0.15
    };
}

async function mtFetchRaw(url) {
    if (typeof safeFetch === 'function') {
        const result = await safeFetch(url);
        if (result && result.ok) return result.data;
        throw new Error((result && (result.error || result.status)) || 'Fetch failed');
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error('Status ' + response.status);
    const text = await response.text();
    try { return JSON.parse(text); } catch (e) { return text; }
}

async function mtFetchJson(url) {
    const data = await mtFetchRaw(url);
    if (data && typeof data === 'object') return data;
    if (typeof data === 'string') return JSON.parse(data);
    throw new Error('No JSON from ' + url);
}

async function mtFetchText(url) {
    const data = await mtFetchRaw(url);
    if (typeof data === 'string') return data;
    if (data == null) return '';
    return String(data);
}

function mtParseCboeCsv(text) {
    const lines = String(text || '').trim().split(/\r?\n/);
    if (lines.length < 2) return [];
    const header = lines[0].split(',').map(h => h.trim().toUpperCase());
    const closeIdx = header.indexOf('CLOSE') >= 0 ? header.indexOf('CLOSE') : header.length - 1;
    const out = [];
    for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        const rawDate = (cols[0] || '').trim();
        const parts = rawDate.split('/');
        if (parts.length !== 3) continue;
        const date = `${parts[2]}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`;
        const value = parseFloat(cols[closeIdx]);
        if (Number.isFinite(value)) out.push({ date, value });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function mtFetchCboe(symbol) {
    try {
        const text = await mtFetchText(`${MT_CBOE}/${symbol}_History.csv`);
        return mtParseCboeCsv(text);
    } catch (e) {
        console.warn('Cboe fetch failed', symbol, e);
        return [];
    }
}

async function mtFetchHom(path) {
    try {
        return await mtFetchJson(`${MT_HOM}/${path}`);
    } catch (e) {
        console.warn('History of Market fetch failed', path, e);
        return null;
    }
}

function mtYahooSeries(payload) {
    const result = payload && payload.chart && payload.chart.result && payload.chart.result[0];
    if (!result || !result.timestamp) return { prices: [], dividends: [] };
    const closes = (((result.indicators || {}).quote || [])[0] || {}).close || [];
    const prices = [];
    result.timestamp.forEach((ts, i) => {
        const value = closes[i];
        if (!Number.isFinite(value)) return;
        const date = new Date(ts * 1000).toISOString().slice(0, 10);
        prices.push({ date, value });
    });
    const dividends = [];
    const divMap = (result.events && result.events.dividends) || {};
    Object.keys(divMap).forEach(key => {
        const item = divMap[key];
        if (!item || !Number.isFinite(item.amount)) return;
        const date = new Date((item.date || Number(key)) * 1000).toISOString().slice(0, 10);
        dividends.push({ date, value: item.amount });
    });
    dividends.sort((a, b) => a.date.localeCompare(b.date));
    return { prices, dividends };
}

async function mtFetchYahoo(symbol, range = '5y') {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${encodeURIComponent(range)}&events=div`;
    const data = await mtFetchJson(url);
    const parsed = mtYahooSeries(data);
    if (!parsed.prices.length) throw new Error('No Yahoo prices for ' + symbol);
    return parsed;
}

function mtTwelvePayloadToSeries(payload) {
    const values = payload && payload.values;
    if (!Array.isArray(values)) return [];
    return values
        .map(row => ({ date: row.datetime, value: parseFloat(row.close) }))
        .filter(row => row.date && Number.isFinite(row.value))
        .sort((a, b) => a.date.localeCompare(b.date));
}

async function mtFetchTwelveBatch(symbols, apiKey, onProgress, outputsize = 1300) {
    const seriesBySymbol = {};
    const pending = symbols.slice();
    let creditsLeft = 8;
    let planLimit = 8;
    if (typeof cefReadTwelveUsage === 'function') {
        try {
            const usage = await cefReadTwelveUsage(apiKey);
            planLimit = usage.planLimit || 8;
            creditsLeft = usage.creditsLeftHeader != null ? usage.creditsLeftHeader : Math.max(0, planLimit - usage.currentUsage);
        } catch (e) {}
    }
    while (pending.length) {
        if (creditsLeft < 1) {
            if (onProgress) onProgress('Waiting for Twelve Data credits to reset…');
            const waitMs = 60000 - (Date.now() % 60000) + 1500;
            await new Promise(resolve => setTimeout(resolve, waitMs));
            creditsLeft = planLimit;
        }
        const batch = pending.splice(0, Math.min(creditsLeft, pending.length, 8));
        if (onProgress) onProgress(`Fetching ETF prices… ${symbols.length - pending.length} of ${symbols.length}`);
        const url = `https://api.twelvedata.com/time_series?symbol=${batch.join(',')}&interval=1day&outputsize=${encodeURIComponent(outputsize)}&apikey=${encodeURIComponent(apiKey)}`;
        const response = await safeFetch(url);
        const headerLeft = response && response.headers ? Number(response.headers['api-credits-left']) : NaN;
        if (Number.isFinite(headerLeft)) creditsLeft = headerLeft;
        else creditsLeft = Math.max(0, creditsLeft - batch.length);
        const data = response && response.data;
        if (!response || !response.ok || (data && (data.status === 'error' || Number(data.code) === 429))) {
            pending.unshift(...batch);
            creditsLeft = 0;
            continue;
        }
        batch.forEach(symbol => {
            const payload = batch.length === 1 && data && data.values ? data : (data ? data[symbol] : null);
            seriesBySymbol[symbol] = mtTwelvePayloadToSeries(payload);
        });
    }
    return seriesBySymbol;
}

async function mtLoadPriceMap(symbols, onProgress, options = {}) {
    const range = options.range || '5y';
    const outputsize = options.outputsize || (range === '5y' ? 1300 : 2600);
    const out = {};
    let yahooOk = true;
    for (const symbol of symbols) {
        try {
            if (onProgress) onProgress(`Fetching ${symbol} prices…`);
            out[symbol] = await mtFetchYahoo(symbol, range);
        } catch (e) {
            yahooOk = false;
            console.warn('Yahoo price fetch failed', symbol, e);
            break;
        }
    }
    if (yahooOk && symbols.every(symbol => out[symbol] && out[symbol].prices.length)) return out;

    const apiKey = typeof getApiKey === 'function' ? getApiKey('twelveData') : '';
    if (!apiKey) return out;
    const missing = symbols.filter(symbol => !out[symbol] || !out[symbol].prices.length);
    if (!missing.length) return out;
    const twelve = await mtFetchTwelveBatch(missing, apiKey, onProgress, outputsize);
    missing.forEach(symbol => {
        out[symbol] = { prices: twelve[symbol] || [], dividends: (out[symbol] && out[symbol].dividends) || [] };
    });
    return out;
}

function mtTrailingYield(prices, dividends) {
    const last = mtLast(prices);
    if (!last || !dividends || !dividends.length) return null;
    const start = mtLookback(prices, 365);
    const startDate = start ? start.date : dividends[0].date;
    const paid = dividends.filter(row => row.date > startDate && row.date <= last.date);
    if (!paid.length || !last.value) return null;
    const total = paid.reduce((sum, row) => sum + row.value, 0);
    return (total / last.value) * 100;
}

function mtTrailingYieldSeries(prices, dividends) {
    if (!prices || !prices.length || !dividends || !dividends.length) return [];
    const firstDivDate = dividends[0].date;
    const out = [];
    for (const row of prices) {
        if (!mtNum(row.value) || !row.value) continue;
        const start = new Date(row.date + 'T00:00:00');
        start.setDate(start.getDate() - 365);
        const startDate = start.toISOString().slice(0, 10);
        if (startDate < firstDivDate) continue;
        let total = 0;
        for (const div of dividends) {
            if (div.date > startDate && div.date <= row.date) total += div.value;
        }
        if (total > 0) out.push({ date: row.date, value: (total / row.value) * 100 });
    }
    return out;
}

function mtQuarterlyYoY(series) {
    const last = mtLast(series);
    if (!last) return null;
    const prev = mtLookback(series, 365);
    if (!prev || !prev.value) return null;
    return ((last.value - prev.value) / prev.value) * 100;
}

function mtMoneyBillionsFromMillions(value) {
    if (!mtNum(value)) return '--';
    return '$' + (Number(value) / 1000).toFixed(0) + 'B';
}

function mtIndexRow(name, series) {
    const last = mtLast(series);
    return {
        name,
        level: last ? last.value : null,
        r1: mtReturn(series, 30),
        r3: mtReturn(series, 91),
        ytd: mtYtdReturn(series),
        r12: mtReturn(series, 365),
        vs200: mtVsSma(series, 200)
    };
}

function mtRenderIndexTable(tbodyId, rows) {
    const body = mtEl(tbodyId);
    if (!body) return;
    body.innerHTML = rows.map(row => `
        <tr class="border-b border-gray-800">
            <td class="py-2 pr-3">${row.name}</td>
            <td class="py-2 pr-3 text-right">${mtFmt(row.level, row.level > 1000 ? 1 : 2)}</td>
            <td class="py-2 pr-3 text-right">${mtFmtSigned(row.r1, 1, '%')}</td>
            <td class="py-2 pr-3 text-right">${mtFmtSigned(row.r3, 1, '%')}</td>
            <td class="py-2 pr-3 text-right">${mtFmtSigned(row.ytd, 1, '%')}</td>
            <td class="py-2 pr-3 text-right">${mtFmtSigned(row.r12, 1, '%')}</td>
            <td class="py-2 text-right">${mtFmtSigned(row.vs200, 1, '%')}</td>
        </tr>
    `).join('');
}

function mtBreadthSeries(payload, key) {
    const rows = payload && Array.isArray(payload.series) ? payload.series : [];
    return rows
        .map(row => ({ date: row.date, value: Number(row[key]) }))
        .filter(row => row.date && Number.isFinite(row.value));
}

async function loadUsStocksData() {
    const loadingEl = mtEl('usStocksLoading');
    const contentEl = mtEl('usStocksContent');
    const loadingText = mtEl('usStocksLoadingText');
    if (!loadingEl || !contentEl) return;

    loadingEl.classList.remove('hidden');
    contentEl.classList.add('hidden');
    if (loadingText) loadingText.textContent = 'Loading US stock market data...';

    try {
        const startDate = new Date();
        startDate.setFullYear(startDate.getFullYear() - 20);
        const start = startDate.toISOString().slice(0, 10);

        const [
            spx, nasdaq, djia, vix, vix3m, dgs10, hy, ig, nfci, curve, gdp, equities, cpi,
            earnings, cor1m, cor3m, skew, dspx,
            spxBreadth, ndxBreadth, mag7Corr, mag7Conc, concentration
        ] = await Promise.all([
            fetchFREDData('SP500', start),
            fetchFREDData('NASDAQCOM', start),
            fetchFREDData('DJIA', start),
            fetchFREDData('VIXCLS', start),
            fetchFREDData('VXVCLS', start),
            fetchFREDData('DGS10', start),
            fetchFREDData('BAMLH0A0HYM2', start),
            fetchFREDData('BAMLC0A0CM', start),
            fetchFREDData('NFCI', start),
            fetchFREDData('T10Y2Y', start),
            fetchFREDData('GDP', start),
            fetchFREDData('NCBEILQ027S', start),
            fetchFREDData('CPIAUCSL', start),
            typeof fetchSP500Earnings === 'function' ? fetchSP500Earnings() : Promise.resolve([]),
            mtFetchCboe('COR1M'),
            mtFetchCboe('COR3M'),
            mtFetchCboe('SKEW'),
            mtFetchCboe('DSPX'),
            mtFetchHom('sp500/breadth.json'),
            mtFetchHom('ndx/breadth.json'),
            mtFetchHom('mag7/correlation.json'),
            mtFetchHom('mag7/concentration.json'),
            mtFetchHom('latest/concentration.json')
        ]);

        if (!spx || !spx.length) throw new Error('No S&P 500 data available');

        if (loadingText) loadingText.textContent = 'Loading participation ETFs…';
        const etfs = await mtLoadPriceMap(['SPY', 'RSP', 'IWM'], text => {
            if (loadingText) loadingText.textContent = text;
        });

        const capeData = (typeof calculateCAPE === 'function') ? calculateCAPE(spx, earnings, cpi) : [];
        const peData = (typeof calculatePERatio === 'function') ? calculatePERatio(spx, earnings) : [];
        const cape = mtLastValue(capeData);
        const pe = peData.length ? peData[peData.length - 1].pe : null;
        const earnYield = peData.length ? peData[peData.length - 1].earningsYield * 100 : null;
        const y10 = mtLastValue(dgs10);
        const erp = mtNum(earnYield) && mtNum(y10) ? earnYield - y10 : null;

        const equityGdp = [];
        (equities || []).forEach(row => {
            const gdpObs = mtFindOnOrBefore(gdp, row.date);
            if (!gdpObs || !gdpObs.value) return;
            equityGdp.push({ date: row.date, value: (row.value / 1000) / gdpObs.value * 100 });
        });
        const buffett = mtLastValue(equityGdp);

        const spxLast = mtLast(spx);
        const nasdaqLast = mtLast(nasdaq);
        const vixLast = mtLastValue(vix);
        const vix3mLast = mtLastValue(vix3m);
        const dd = mtDrawdown(spx, 365);
        const vs200 = mtVsSma(spx, 200);
        const r3 = mtReturn(spx, 91);
        const spy = etfs.SPY ? etfs.SPY.prices : [];
        const rsp = etfs.RSP ? etfs.RSP.prices : [];
        const iwm = etfs.IWM ? etfs.IWM.prices : [];
        const rspRel = mtRelativeReturn(rsp, spy, 91);
        const iwmRel = mtRelativeReturn(iwm, spy, 91);

        const pct50 = spxBreadth && spxBreadth.latest ? Number(spxBreadth.latest.pct50) : mtLastValue(mtBreadthSeries(spxBreadth, 'pct50'));
        const pct200 = spxBreadth && spxBreadth.latest ? Number(spxBreadth.latest.pct200) : mtLastValue(mtBreadthSeries(spxBreadth, 'pct200'));
        const ndxPct50 = ndxBreadth && ndxBreadth.latest ? Number(ndxBreadth.latest.pct50) : mtLastValue(mtBreadthSeries(ndxBreadth, 'pct50'));
        const ndxPct200 = ndxBreadth && ndxBreadth.latest ? Number(ndxBreadth.latest.pct200) : mtLastValue(mtBreadthSeries(ndxBreadth, 'pct200'));

        const cor1mLast = mtLastValue(cor1m);
        const cor3mLast = mtLastValue(cor3m);
        const mag7Avg = mag7Corr && mag7Corr.latestAvg ? Number(mag7Corr.latestAvg.value) : null;
        const mag7Weight = mag7Conc && mag7Conc.latest ? Number(mag7Conc.latest.weight) : null;
        const top10 = concentration && concentration.topShares ? Number(concentration.topShares.top10) : null;

        const hyLast = mtLastValue(hy);
        const igLast = mtLastValue(ig);
        const nfciLast = mtLastValue(nfci);
        const curveLast = mtLastValue(curve);
        const skewLast = mtLastValue(skew);
        const dspxLast = mtLastValue(dspx);

        mtSet('usSpxLevel', mtFmt(spxLast && spxLast.value, 1));
        mtSet('usSpxChange', `${mtFmtSigned(mtReturn(spx, 1), 2, '%')} today · ${spxLast ? formatLatestDate(spxLast.date) : '--'}`);
        mtSet('usNdxLevel', mtFmt(nasdaqLast && nasdaqLast.value, 1));
        mtSet('usNdxChange', `${mtFmtSigned(mtReturn(nasdaq, 1), 2, '%')} today`);
        mtSet('usVixLevel', mtFmt(vixLast, 2));
        mtSet('usVixNote', mtNum(vix3mLast) ? `3-month VIX ${mtFmt(vix3mLast, 2)}` : '--');
        mtSet('usSpxDrawdown', mtFmt(dd, 1, '%'));

        mtSet('usCape', mtFmt(cape, 1));
        mtSet('usCapePct', mtNum(mtPercentile(capeData, cape)) ? `${mtFmt(mtPercentile(capeData, cape), 0)}th percentile, 20 years` : '--');
        mtSet('usPe', mtFmt(pe, 1));
        mtSet('usEarnYield', mtNum(earnYield) ? `Earnings yield ${mtFmt(earnYield, 2, '%')}` : '--');
        mtSet('usErp', mtFmt(erp, 2, '%'));
        mtSet('usBuffett', mtFmt(buffett, 0, '%'));
        mtSet('usBuffettPct', mtNum(mtPercentile(equityGdp, buffett)) ? `${mtFmt(mtPercentile(equityGdp, buffett), 0)}th percentile` : 'Nonfinancial equities / GDP');

        mtSet('usSpxVs200', mtFmtSigned(vs200, 1, '%'));
        mtSet('usSpx3m', mtFmtSigned(r3, 1, '%'));
        mtSet('usRspSpy', mtFmtSigned(rspRel, 1, '%'));
        mtSet('usIwmSpy', mtFmtSigned(iwmRel, 1, '%'));

        mtSet('usSpxPct50', mtPct(pct50));
        mtSet('usSpxPct200', mtPct(pct200));
        mtSet('usNdxPct50', mtPct(ndxPct50));
        mtSet('usNdxPct200', mtPct(ndxPct200));

        mtSet('usCor1m', mtFmt(cor1mLast, 1));
        mtSet('usCor1mPct', mtNum(mtPercentile(cor1m, cor1mLast)) ? `${mtFmt(mtPercentile(cor1m, cor1mLast), 0)}th percentile` : '--');
        mtSet('usCor3m', mtFmt(cor3mLast, 1));
        mtSet('usCor3mPct', mtNum(mtPercentile(cor3m, cor3mLast)) ? `${mtFmt(mtPercentile(cor3m, cor3mLast), 0)}th percentile` : '--');
        mtSet('usMag7Corr', mtFmt(mag7Avg, 2));
        mtSet('usMag7Weight', mtFmt(mag7Weight, 1, '%'));
        mtSet('usTop10Weight', mtNum(top10) ? `Top 10 weight ${mtFmt(top10, 1, '%')}` : '--');

        mtSet('usHyOas', mtFmt(hyLast, 2, '%'));
        mtSet('usIgOas', mtFmt(igLast, 2, '%'));
        mtSet('usNfci', mtFmt(nfciLast, 2));
        mtSet('usSkewDspx', `${mtFmt(skewLast, 0)} / ${mtFmt(dspxLast, 1)}`);

        const capePct = mtPercentile(capeData, cape);
        let valTone = 'watch';
        let valLabel = 'Mixed';
        if (mtNum(capePct) && capePct >= 80 && mtNum(erp) && erp < 1.5) {
            valTone = 'bad'; valLabel = 'Expensive';
        } else if (mtNum(capePct) && capePct <= 30 && mtNum(erp) && erp > 3) {
            valTone = 'good'; valLabel = 'Cheap';
        } else if (mtNum(erp) && erp < 1) {
            valTone = 'bad'; valLabel = 'Thin premium';
        }
        mtSetTone('usValuationTone', valLabel, valTone);
        mtSet('usValuationNote', `CAPE ${mtFmt(cape, 1)}, ERP ${mtFmt(erp, 2, '%')}, equities/GDP ${mtFmt(buffett, 0, '%')}.`);

        let trendTone = 'watch';
        let trendLabel = 'Mixed';
        if (mtNum(vs200) && vs200 > 0 && mtNum(r3) && r3 > 0) { trendTone = 'good'; trendLabel = 'Uptrend'; }
        else if (mtNum(vs200) && vs200 < 0 && mtNum(r3) && r3 < 0) { trendTone = 'bad'; trendLabel = 'Downtrend'; }
        mtSetTone('usTrendTone', trendLabel, trendTone);
        mtSet('usTrendNote', `S&P ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average, ${mtFmtSigned(r3, 1, '%')} over 3 months.`);

        let breadthTone = 'watch';
        let breadthLabel = 'Mixed';
        if (mtNum(pct200) && pct200 >= 70) { breadthTone = 'good'; breadthLabel = 'Broad'; }
        else if (mtNum(pct200) && pct200 <= 30) { breadthTone = 'bad'; breadthLabel = 'Washed out'; }
        else if (mtNum(pct200) && pct200 < 50 && mtNum(vs200) && vs200 > 0) { breadthTone = 'watch'; breadthLabel = 'Narrow'; }
        mtSetTone('usBreadthTone', breadthLabel, breadthTone);
        mtSet('usBreadthNote', `${mtPct(pct200)} of S&P 500 members are above their 200-day average.`);

        let riskTone = 'watch';
        let riskLabel = 'Balanced';
        if ((mtNum(vixLast) && vixLast >= 25) || (mtNum(hyLast) && hyLast >= 5) || (mtNum(nfciLast) && nfciLast > 0.2)) {
            riskTone = 'bad'; riskLabel = 'Elevated';
        } else if (mtNum(vixLast) && vixLast < 16 && mtNum(hyLast) && hyLast < 3.5 && mtNum(cor1mLast) && cor1mLast < 25) {
            riskTone = 'good'; riskLabel = 'Calm';
        } else if (mtNum(cor1mLast) && cor1mLast >= 45) {
            riskTone = 'watch'; riskLabel = 'High correlation';
        }
        mtSetTone('usRiskTone', riskLabel, riskTone);
        mtSet('usRiskNote', `VIX ${mtFmt(vixLast, 1)}, COR1M ${mtFmt(cor1mLast, 1)}, HY OAS ${mtFmt(hyLast, 2, '%')}.`);

        const headlineBits = [valLabel, trendLabel.toLowerCase(), breadthLabel.toLowerCase() + ' breadth'];
        mtSet('usStocksHeadline', headlineBits.join(' · '));
        mtSet('usStocksLead', `The S&P 500 is at ${mtFmt(spxLast && spxLast.value, 1)}, ${mtFmt(dd, 1, '%')} from its 1-year high. Valuation screens ${valLabel.toLowerCase()}, the tape is in a ${trendLabel.toLowerCase()}, and breadth is ${breadthLabel.toLowerCase()}. Mag 7 realized correlation is ${mtFmt(mag7Avg, 2)} and implied 1-month correlation is ${mtFmt(cor1mLast, 1)}.`);

        mtSet('usValuationText', `CAPE at ${mtFmt(cape, 1)} sits in the ${mtFmt(capePct, 0)}th percentile of the last 20 years. Trailing earnings yield is ${mtFmt(earnYield, 2, '%')} against a 10-year Treasury yield of ${mtFmt(y10, 2, '%')}, so the equity risk premium is ${mtFmt(erp, 2, '%')}. Nonfinancial corporate equities are ${mtFmt(buffett, 0, '%')} of GDP. A thin premium plus a high CAPE means future returns have less valuation cushion if earnings or rates disappoint.`);
        mtSet('usTrendText', `The S&P 500 is ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average. Equal-weight stocks ${mtNum(rspRel) ? (rspRel >= 0 ? 'outpaced' : 'lagged') : 'moved versus'} the cap-weighted index by ${mtFmtSigned(rspRel, 1, '%')} over 3 months, and small caps ${mtNum(iwmRel) ? (iwmRel >= 0 ? 'outpaced' : 'lagged') : 'moved versus'} the S&P by ${mtFmtSigned(iwmRel, 1, '%')}. When the cap-weighted index rises and equal-weight or breadth lags, fewer stocks are doing the work.`);
        mtSet('usBreadthText', `${mtPct(pct50)} of S&P 500 members are above their 50-day average and ${mtPct(pct200)} are above their 200-day average. Nasdaq-100 breadth is ${mtPct(ndxPct50)} above the 50-day and ${mtPct(ndxPct200)} above the 200-day. Readings above 70% on the 200-day measure are broad strength; readings under 30% have marked washouts.`);
        mtSet('usCorrText', `Cboe 1-month implied correlation is ${mtFmt(cor1mLast, 1)} and 3-month implied correlation is ${mtFmt(cor3mLast, 1)}. Mag 7 60-day realized correlation is ${mtFmt(mag7Avg, 2)}. The Mag 7 are ${mtFmt(mag7Weight, 1, '%')} of the S&P 500, and the top 10 names are ${mtFmt(top10, 1, '%')}. Low correlation helps diversification; high correlation plus high concentration means a shock in a few names can move the index.`);

        const support = [];
        const risks = [];
        if (mtNum(vs200) && vs200 > 0) support.push(`S&P 500 is above its 200-day average by ${mtFmt(vs200, 1, '%')}.`);
        else risks.push(`S&P 500 is ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average.`);
        if (mtNum(pct200) && pct200 >= 55) support.push(`Breadth is constructive: ${mtPct(pct200)} of S&P members are above their 200-day average.`);
        if (mtNum(pct200) && pct200 < 50) risks.push(`Breadth is soft: only ${mtPct(pct200)} of S&P members are above their 200-day average.`);
        if (mtNum(erp) && erp >= 2) support.push(`Equity risk premium is ${mtFmt(erp, 2, '%')}, a reasonable cushion over Treasuries.`);
        if (mtNum(erp) && erp < 1.5) risks.push(`Equity risk premium is only ${mtFmt(erp, 2, '%')}.`);
        if (mtNum(capePct) && capePct >= 80) risks.push(`CAPE is in the ${mtFmt(capePct, 0)}th percentile of the last 20 years.`);
        if (mtNum(vixLast) && vixLast < 18) support.push(`VIX at ${mtFmt(vixLast, 1)} is not pricing stress.`);
        if (mtNum(vixLast) && vixLast >= 25) risks.push(`VIX at ${mtFmt(vixLast, 1)} is elevated.`);
        if (mtNum(hyLast) && hyLast < 3.5) support.push(`High-yield spreads at ${mtFmt(hyLast, 2, '%')} are contained.`);
        if (mtNum(hyLast) && hyLast >= 5) risks.push(`High-yield spreads at ${mtFmt(hyLast, 2, '%')} are wide.`);
        if (mtNum(nfciLast) && nfciLast < 0) support.push(`NFCI at ${mtFmt(nfciLast, 2)} says financial conditions are easier than average.`);
        if (mtNum(nfciLast) && nfciLast > 0) risks.push(`NFCI at ${mtFmt(nfciLast, 2)} says financial conditions are tighter than average.`);
        if (mtNum(curveLast) && curveLast < 0) risks.push(`The 10-year minus 2-year curve is inverted at ${mtFmt(curveLast, 2, '%')}.`);
        if (mtNum(cor1mLast) && cor1mLast >= 45) risks.push(`Implied correlation at ${mtFmt(cor1mLast, 1)} is high, so diversification across large stocks is weaker.`);
        if (mtNum(mag7Weight) && mag7Weight >= 30) risks.push(`The Mag 7 are ${mtFmt(mag7Weight, 1, '%')} of the S&P 500.`);
        if (mtNum(rspRel) && rspRel < -2) risks.push(`Equal-weight stocks lagged the S&P by ${mtFmt(Math.abs(rspRel), 1, '%')} over 3 months.`);
        if (mtNum(rspRel) && rspRel > 1) support.push(`Equal-weight stocks beat the S&P by ${mtFmt(rspRel, 1, '%')} over 3 months.`);
        mtFillList('usSupportList', support);
        mtFillList('usRiskList', risks);

        mtRenderIndexTable('usIndexTable', [
            mtIndexRow('S&P 500', spx),
            mtIndexRow('Nasdaq Composite', nasdaq),
            mtIndexRow('Dow Jones', djia),
            mtIndexRow('SPY', spy),
            mtIndexRow('RSP equal weight', rsp),
            mtIndexRow('IWM small caps', iwm)
        ]);

        const capeChart = mtDownsample(capeData.slice(-2520));
        mtChart('usCapeChart', capeChart.map(r => r.date), [mtLine('CAPE', capeChart.map(r => r.value), '#60a5fa', true)]);

        const indexChart = mtDownsample(spx.slice(-756));
        const nasdaqAligned = mtAlign(indexChart, nasdaq);
        mtChart('usIndexChart', nasdaqAligned.labels, [
            mtLine('S&P 500', nasdaqAligned.a, '#60a5fa'),
            mtLine('Nasdaq Composite', nasdaqAligned.b, '#a78bfa')
        ]);

        const b50 = mtBreadthSeries(spxBreadth, 'pct50');
        const b200 = mtBreadthSeries(spxBreadth, 'pct200');
        const breadthAligned = mtAlign(b50, b200);
        mtChart('usBreadthChart', breadthAligned.labels, [
            mtLine('S&P above 50-DMA (%)', breadthAligned.a, '#34d399'),
            mtLine('S&P above 200-DMA (%)', breadthAligned.b, '#60a5fa')
        ]);

        const mag7Hist = (mag7Corr && Array.isArray(mag7Corr.avgPairwise) ? mag7Corr.avgPairwise : [])
            .map(row => ({ date: row.date, value: Number(row.value) * 100 }));
        const corrAligned = mtAlign(mtDownsample(cor1m.slice(-1260)), mag7Hist);
        mtChart('usCorrChart', corrAligned.labels, [
            mtLine('COR1M implied', corrAligned.a, '#f59e0b'),
            mtLine('Mag 7 realized × 100', corrAligned.b, '#60a5fa')
        ]);

        const tickers = (mag7Corr && mag7Corr.tickers) || [];
        const matrix = (mag7Corr && mag7Corr.matrix) || [];
        mtHtml('usMag7CorrHead', '<th class="py-2 pr-2 text-left"> </th>' + tickers.map(t => `<th class="py-2 px-1 text-right">${t}</th>`).join(''));
        mtHtml('usMag7CorrBody', matrix.map((row, i) => `
            <tr class="border-b border-gray-800">
                <td class="py-1 pr-2 font-semibold">${tickers[i] || ''}</td>
                ${row.map(v => `<td class="py-1 px-1 text-right">${mtFmt(v, 2)}</td>`).join('')}
            </tr>
        `).join(''));

        loadingEl.classList.add('hidden');
        contentEl.classList.remove('hidden');
        window.usStocksDataLoaded = true;
        try {
            if (typeof refreshAllChartsForTheme === 'function') refreshAllChartsForTheme();
        } catch (themeError) {
            console.warn('US stocks chart theme refresh skipped', themeError);
        }
    } catch (error) {
        console.error('Error loading US stocks data:', error);
        loadingEl.innerHTML = `
            <div class="text-center">
                <i class="fas fa-exclamation-circle text-red-400 text-4xl mb-4"></i>
                <p class="text-red-400 text-lg font-semibold mb-2">Error loading US stock market data</p>
                <p class="text-gray-400 text-sm mb-4">${error.message}</p>
                <button onclick="loadUsStocksData()" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg">Retry</button>
            </div>
        `;
    }
}

async function loadMuniData() {
    const loadingEl = mtEl('muniLoading');
    const contentEl = mtEl('muniContent');
    const loadingText = mtEl('muniLoadingText');
    if (!loadingEl || !contentEl) return;

    loadingEl.classList.remove('hidden');
    contentEl.classList.add('hidden');
    if (loadingText) loadingText.textContent = 'Loading municipal bond data...';

    try {
        const startDate = new Date();
        startDate.setFullYear(startDate.getFullYear() - 20);
        const start = startDate.toISOString().slice(0, 10);

        const [dgs2, dgs10, dgs30, igYield, nfci, outstanding, households] = await Promise.all([
            fetchFREDData('DGS2', start),
            fetchFREDData('DGS10', start),
            fetchFREDData('DGS30', start),
            fetchFREDData('BAMLC0A0CMEY', start),
            fetchFREDData('NFCI', start),
            fetchFREDData('SLGMSOQ027S', start),
            fetchFREDData('MSABSHNO', start)
        ]);

        if (loadingText) loadingText.textContent = 'Loading municipal and Treasury ETFs…';
        const funds = await mtLoadPriceMap(['MUB', 'VTEB', 'HYD', 'SHM', 'SUB', 'IEF'], text => {
            if (loadingText) loadingText.textContent = text;
        }, { range: '10y', outputsize: 2600 });

        const mub = funds.MUB ? funds.MUB.prices : [];
        const vteb = funds.VTEB ? funds.VTEB.prices : [];
        const hyd = funds.HYD ? funds.HYD.prices : [];
        const shm = funds.SHM ? funds.SHM.prices : [];
        const sub = funds.SUB ? funds.SUB.prices : [];
        const ief = funds.IEF ? funds.IEF.prices : [];
        if (!mub.length) throw new Error('No MUB price history available');

        const mubLast = mtLast(mub);
        const mubYield = mtTrailingYield(mub, funds.MUB && funds.MUB.dividends);
        const tey = rate => mtNum(mubYield) ? mubYield / (1 - rate) : null;
        const y10 = mtLastValue(dgs10);
        const y30 = mtLastValue(dgs30);
        const ig = mtLastValue(igYield);
        const vs200 = mtVsSma(mub, 200);
        const r3 = mtReturn(mub, 91);
        const hydRel = mtRelativeReturn(hyd, mub, 91);
        const durationRel = mtRelativeReturn(mub, shm, 91);
        const vsIef = mtRelativeReturn(mub, ief, 91);
        const nfciLast = mtLastValue(nfci);
        const outLast = mtLast(outstanding);
        const hhLast = mtLast(households);
        const outYoY = mtQuarterlyYoY(outstanding);
        const hhYoY = mtQuarterlyYoY(households);

        mtSet('muniMubPrice', mtFmt(mubLast && mubLast.value, 2));
        mtSet('muniMubChange', `${mtFmtSigned(mtReturn(mub, 1), 2, '%')} · ${mubLast ? formatLatestDate(mubLast.date) : '--'}`);
        mtSet('muniMubYield', mtFmt(mubYield, 2, '%'));
        mtSet('muniMubYieldNote', mtNum(mubYield) ? 'Last 12 months of distributions / price' : 'Distributions unavailable on this refresh');
        mtSet('muniTaxEq', mtFmt(tey(0.37), 2, '%'));
        mtSet('muniDgs10', mtFmt(y10, 2, '%'));
        mtSet('muniYieldGap', mtNum(mubYield) && mtNum(y10) ? `MUB yield is ${mtFmt(y10 - mubYield, 2, '%')} below the 10-year Treasury` : '--');
        mtSet('muniTey24', mtFmt(tey(0.24), 2, '%'));
        mtSet('muniTey32', mtFmt(tey(0.32), 2, '%'));
        mtSet('muniTey37', mtFmt(tey(0.37), 2, '%'));
        mtSet('muniIgYield', mtFmt(ig, 2, '%'));
        mtSet('muniMubVs200', mtFmtSigned(vs200, 1, '%'));
        mtSet('muniMub3m', mtFmtSigned(r3, 1, '%'));
        mtSet('muniHydMub', mtFmtSigned(hydRel, 1, '%'));
        mtSet('muniMubShm', mtFmtSigned(durationRel, 1, '%'));
        mtSet('muniOutstanding', mtMoneyBillionsFromMillions(outLast && outLast.value));
        mtSet('muniOutstandingChg', mtNum(outYoY) ? `${mtFmtSigned(outYoY, 1, '%')} versus a year ago · ${outLast ? formatLatestDate(outLast.date) : ''}` : '--');
        mtSet('muniHouseholds', mtMoneyBillionsFromMillions(hhLast && hhLast.value));
        mtSet('muniHouseholdsChg', mtNum(hhYoY) ? `${mtFmtSigned(hhYoY, 1, '%')} versus a year ago` : '--');
        mtSet('muniDgs30', mtFmt(y30, 2, '%'));
        mtSet('muniNfci', mtFmt(nfciLast, 2));

        let valTone = 'watch';
        let valLabel = 'Fair';
        if (mtNum(mubYield) && mtNum(y10)) {
            const ratio = (mubYield / y10) * 100;
            if (ratio >= 90) { valTone = 'good'; valLabel = 'Cheap vs Treasuries'; }
            else if (ratio <= 70) { valTone = 'bad'; valLabel = 'Rich vs Treasuries'; }
            else { valLabel = 'Mid-range vs Treasuries'; }
            mtSet('muniValuationNote', `MUB trailing yield is ${mtFmt(ratio, 0)}% of the 10-year Treasury yield.`);
        } else {
            mtSet('muniValuationNote', 'Trailing yield was not available, so valuation uses price versus Treasuries.');
            if (mtNum(vsIef) && vsIef > 1) { valTone = 'good'; valLabel = 'Beating Treasuries'; }
            if (mtNum(vsIef) && vsIef < -1) { valTone = 'watch'; valLabel = 'Lagging Treasuries'; }
        }
        mtSetTone('muniValuationTone', valLabel, valTone);

        let trendTone = 'watch';
        let trendLabel = 'Mixed';
        if (mtNum(vs200) && vs200 > 0 && mtNum(r3) && r3 > 0) { trendTone = 'good'; trendLabel = 'Uptrend'; }
        else if (mtNum(vs200) && vs200 < 0 && mtNum(r3) && r3 < 0) { trendTone = 'bad'; trendLabel = 'Downtrend'; }
        mtSetTone('muniTrendTone', trendLabel, trendTone);
        mtSet('muniTrendNote', `MUB is ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average.`);

        let creditTone = 'watch';
        let creditLabel = 'Balanced';
        if (mtNum(hydRel) && hydRel < -1.5) { creditTone = 'bad'; creditLabel = 'Credit lagging'; }
        else if (mtNum(durationRel) && durationRel > 1) { creditTone = 'good'; creditLabel = 'Duration bid'; }
        else if (mtNum(durationRel) && durationRel < -1) { creditTone = 'watch'; creditLabel = 'Short end leading'; }
        mtSetTone('muniCreditTone', creditLabel, creditTone);
        mtSet('muniCreditNote', `HYD versus MUB ${mtFmtSigned(hydRel, 1, '%')} over 3 months. MUB versus SHM ${mtFmtSigned(durationRel, 1, '%')}.`);

        let supplyTone = 'watch';
        let supplyLabel = 'Stable';
        if (mtNum(hhYoY) && hhYoY > 2) { supplyTone = 'good'; supplyLabel = 'Household bid'; }
        else if (mtNum(hhYoY) && hhYoY < -2) { supplyTone = 'bad'; supplyLabel = 'Household selling'; }
        mtSetTone('muniSupplyTone', supplyLabel, supplyTone);
        mtSet('muniSupplyNote', `Outstanding ${mtFmtSigned(outYoY, 1, '%')} YoY. Household holdings ${mtFmtSigned(hhYoY, 1, '%')} YoY.`);

        mtSet('muniHeadline', `${valLabel} · ${trendLabel.toLowerCase()} · ${creditLabel.toLowerCase()}`);
        mtSet('muniLead', `MUB is at ${mtFmt(mubLast && mubLast.value, 2)}, ${mtFmtSigned(r3, 1, '%')} over 3 months. Trailing yield is ${mtFmt(mubYield, 2, '%')}, or ${mtFmt(tey(0.37), 2, '%')} taxable-equivalent at 37%. The 10-year Treasury is ${mtFmt(y10, 2, '%')}. High-yield munis ${mtNum(hydRel) ? (hydRel >= 0 ? 'beat' : 'lagged') : 'moved versus'} investment-grade munis by ${mtFmtSigned(hydRel, 1, '%')} over 3 months.`);

        mtSet('muniValuationText', mtNum(mubYield)
            ? `MUB's trailing yield of ${mtFmt(mubYield, 2, '%')} equals ${mtFmt(tey(0.24), 2, '%')} at a 24% federal rate, ${mtFmt(tey(0.32), 2, '%')} at 32%, and ${mtFmt(tey(0.37), 2, '%')} at 37%. The 10-year Treasury yields ${mtFmt(y10, 2, '%')} and investment-grade corporates yield ${mtFmt(ig, 2, '%')}. A higher muni-to-Treasury yield ratio means tax-exempt bonds are cheaper versus taxable bonds. This trailing ETF yield is a proxy, not the AAA 10-year scale.`
            : `Distribution history was not available on this refresh, so taxable-equivalent yield cannot be computed. Price versus IEF and the level of Treasury and corporate yields are the fallback valuation context.`);
        mtSet('muniTrendText', `MUB is ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average and ${mtFmtSigned(r3, 1, '%')} over 3 months. Versus intermediate Treasuries, MUB moved ${mtFmtSigned(vsIef, 1, '%')} over the same window. The chart shows cumulative price return from the same start date. If HYD is above MUB, high-yield munis are leading investment-grade. If MUB is above SHM, longer munis are leading the short end.`);
        mtSet('muniSupplyText', `Municipal securities outstanding are ${mtMoneyBillionsFromMillions(outLast && outLast.value)}, ${mtFmtSigned(outYoY, 1, '%')} versus a year ago. Households and nonprofits hold ${mtMoneyBillionsFromMillions(hhLast && hhLast.value)}, ${mtFmtSigned(hhYoY, 1, '%')} versus a year ago. Rising household holdings with stable supply is a demand bid; falling holdings with rising supply is a harder tape.`);

        const support = [];
        const risks = [];
        if (mtNum(vs200) && vs200 > 0) support.push(`MUB is above its 200-day average by ${mtFmt(vs200, 1, '%')}.`);
        else risks.push(`MUB is ${mtFmtSigned(vs200, 1, '%')} versus its 200-day average.`);
        if (mtNum(mubYield) && mtNum(tey(0.37)) && mtNum(y10) && tey(0.37) > y10) support.push(`At 37%, the taxable-equivalent yield of ${mtFmt(tey(0.37), 2, '%')} beats the 10-year Treasury.`);
        if (mtNum(mubYield) && mtNum(tey(0.24)) && mtNum(y10) && tey(0.24) < y10) risks.push(`At 24%, the taxable-equivalent yield of ${mtFmt(tey(0.24), 2, '%')} does not beat the 10-year Treasury.`);
        if (mtNum(hydRel) && hydRel >= 0) support.push(`High-yield munis kept pace with or beat investment-grade munis over 3 months.`);
        if (mtNum(hydRel) && hydRel < -1.5) risks.push(`High-yield munis lagged MUB by ${mtFmt(Math.abs(hydRel), 1, '%')} over 3 months.`);
        if (mtNum(hhYoY) && hhYoY > 0) support.push(`Household muni holdings rose ${mtFmt(hhYoY, 1, '%')} over the past year.`);
        if (mtNum(hhYoY) && hhYoY < -2) risks.push(`Household muni holdings fell ${mtFmt(Math.abs(hhYoY), 1, '%')} over the past year.`);
        if (mtNum(outYoY) && outYoY > 4) risks.push(`Municipal securities outstanding rose ${mtFmt(outYoY, 1, '%')} over the past year.`);
        if (mtNum(nfciLast) && nfciLast > 0) risks.push(`NFCI at ${mtFmt(nfciLast, 2)} means financial conditions are tighter than average.`);
        if (mtNum(y10) && y10 >= 5) risks.push(`The 10-year Treasury at ${mtFmt(y10, 2, '%')} is a high hurdle for tax-exempt yields.`);
        if (mtNum(vsIef) && vsIef < -1.5) risks.push(`MUB lagged intermediate Treasuries by ${mtFmt(Math.abs(vsIef), 1, '%')} over 3 months.`);
        mtFillList('muniSupportList', support);
        mtFillList('muniRiskList', risks);

        const fundRows = [
            { name: 'MUB', role: 'National IG munis', series: mub },
            { name: 'VTEB', role: 'National IG munis', series: vteb },
            { name: 'HYD', role: 'High-yield munis', series: hyd },
            { name: 'SHM', role: 'Short munis', series: shm },
            { name: 'SUB', role: 'Short munis', series: sub },
            { name: 'IEF', role: '7-10 year Treasuries', series: ief }
        ];
        const body = mtEl('muniFundTable');
        if (body) {
            body.innerHTML = fundRows.map(row => `
                <tr class="border-b border-gray-800">
                    <td class="py-2 pr-3 font-semibold">${row.name}</td>
                    <td class="py-2 pr-3">${row.role}</td>
                    <td class="py-2 pr-3 text-right">${mtFmt(mtLastValue(row.series), 2)}</td>
                    <td class="py-2 pr-3 text-right">${mtFmtSigned(mtReturn(row.series, 30), 1, '%')}</td>
                    <td class="py-2 pr-3 text-right">${mtFmtSigned(mtReturn(row.series, 91), 1, '%')}</td>
                    <td class="py-2 pr-3 text-right">${mtFmtSigned(mtYtdReturn(row.series), 1, '%')}</td>
                    <td class="py-2 pr-3 text-right">${mtFmtSigned(mtReturn(row.series, 365), 1, '%')}</td>
                    <td class="py-2 text-right">${mtFmtSigned(mtVsSma(row.series, 200), 1, '%')}</td>
                </tr>
            `).join('');
        }

        const rel = mtAlign(mtDownsample(mub.slice(-756)), ief);
        const mubRebased = [];
        const iefRebased = [];
        if (rel.a.length) {
            const a0 = rel.a[0];
            const b0 = rel.b[0];
            rel.a.forEach((v, i) => {
                mubRebased.push(a0 ? (v / a0) * 100 : null);
                iefRebased.push(b0 ? (rel.b[i] / b0) * 100 : null);
            });
        }
        mtChart('muniRelativeChart', rel.labels, [
            mtLine('MUB, rebased', mubRebased, '#60a5fa'),
            mtLine('IEF, rebased', iefRebased, '#f59e0b')
        ]);

        const yieldSeries = mtTrailingYieldSeries(mub, funds.MUB && funds.MUB.dividends);
        const yieldRatio = mtRatioAsOf(yieldSeries, dgs10, 100);
        const priceRatio = mtPriceRatio(mub, ief);
        const yieldRatioNow = mtLastValue(yieldRatio);
        const priceRatioNow = mtLastValue(priceRatio);
        const yieldRatioAvg = mtMean(yieldRatio);
        const priceRatioAvg = mtMean(priceRatio);
        const yieldRatioPct = mtPercentile(yieldRatio, yieldRatioNow);
        const priceRatioPct = mtPercentile(priceRatio, priceRatioNow);

        mtSet('muniYieldRatioNow', mtFmt(yieldRatioNow, 1, '%'));
        mtSet('muniYieldRatioNote', mtNum(yieldRatioNow)
            ? `Trailing MUB yield is ${mtFmt(yieldRatioNow, 1)}% of the 10-year Treasury`
            : 'Needs MUB distribution history on this refresh');
        mtSet('muniYieldRatioAvg', mtFmt(yieldRatioAvg, 1, '%'));
        mtSet('muniYieldRatioAvgNote', mtNum(yieldRatioPct)
            ? `Current reading is in the ${mtFmt(yieldRatioPct, 0)}th percentile`
            : 'Average of the loaded history');
        mtSet('muniPriceRatioNow', mtFmt(priceRatioNow, 3));
        mtSet('muniPriceRatioAvg', mtFmt(priceRatioAvg, 3));
        mtSet('muniPriceRatioAvgNote', mtNum(priceRatioPct)
            ? `Current reading is in the ${mtFmt(priceRatioPct, 0)}th percentile`
            : 'Average of the loaded history');
        mtSet('muniRatioText', mtNum(yieldRatioNow)
            ? `The top chart is MUB's trailing yield divided by the 10-year Treasury yield. A higher reading means tax-exempt bonds are cheaper versus Treasuries. The ratio spiked in 2020 because Treasury yields collapsed while MUB's trailing yield stayed higher. The lower chart is MUB's price divided by IEF, the 7-10 year Treasury ETF. A rising price ratio means munis are gaining on intermediate Treasuries.`
            : `Distribution history was not available, so the muni-to-Treasury yield ratio cannot be plotted. The price-ratio chart still shows MUB divided by IEF, the 7-10 year Treasury ETF.`);

        const yieldRatioChart = mtDownsample(yieldRatio);
        if (yieldRatioChart.length) {
            const yieldAvgLine = yieldRatioChart.map(() => yieldRatioAvg);
            mtChart('muniYieldRatioChart', yieldRatioChart.map(row => row.date), [
                mtLine('MUB yield / 10-year Treasury (%)', yieldRatioChart.map(row => row.value), '#60a5fa', true),
                mtLine('Average', yieldAvgLine, '#9ca3af')
            ]);
        } else {
            mtClearChart('muniYieldRatioChart');
        }
        const priceRatioChart = mtDownsample(priceRatio);
        if (priceRatioChart.length) {
            const priceAvgLine = priceRatioChart.map(() => priceRatioAvg);
            mtChart('muniPriceRatioChart', priceRatioChart.map(row => row.date), [
                mtLine('MUB / IEF', priceRatioChart.map(row => row.value), '#34d399', true),
                mtLine('Average', priceAvgLine, '#9ca3af')
            ]);
        } else {
            mtClearChart('muniPriceRatioChart');
        }

        const trendWindow = mtDownsample(mub.slice(-756));
        const trendLabels = [];
        const mubRet = [];
        const hydRet = [];
        const shmRet = [];
        let mub0 = null;
        let hyd0 = null;
        let shm0 = null;
        trendWindow.forEach(row => {
            const hydObs = mtFindOnOrBefore(hyd, row.date);
            const shmObs = mtFindOnOrBefore(shm, row.date);
            if (!hydObs || !shmObs || !row.value || !hydObs.value || !shmObs.value) return;
            if (mub0 == null) {
                mub0 = row.value;
                hyd0 = hydObs.value;
                shm0 = shmObs.value;
            }
            trendLabels.push(row.date);
            mubRet.push(((row.value / mub0) - 1) * 100);
            hydRet.push(((hydObs.value / hyd0) - 1) * 100);
            shmRet.push(((shmObs.value / shm0) - 1) * 100);
        });
        if (trendLabels.length) {
            mtChart('muniPriceChart', trendLabels, [
                mtLine('MUB return (%)', mubRet, '#60a5fa'),
                mtLine('HYD return (%)', hydRet, '#f87171'),
                mtLine('SHM return (%)', shmRet, '#f59e0b')
            ]);
        } else {
            mtClearChart('muniPriceChart');
        }

        const supply = mtDownsample(outstanding, 80);
        const hhAligned = mtAlign(supply, households);
        mtChart('muniSupplyChart', hhAligned.labels, [
            mtLine('Muni securities outstanding ($ millions)', hhAligned.a, '#60a5fa'),
            mtLine('Household holdings ($ millions)', hhAligned.b, '#34d399')
        ]);

        loadingEl.classList.add('hidden');
        contentEl.classList.remove('hidden');
        window.muniDataLoaded = true;
        try {
            if (typeof refreshAllChartsForTheme === 'function') refreshAllChartsForTheme();
        } catch (themeError) {
            console.warn('Muni chart theme refresh skipped', themeError);
        }
    } catch (error) {
        console.error('Error loading municipal bond data:', error);
        loadingEl.innerHTML = `
            <div class="text-center">
                <i class="fas fa-exclamation-circle text-red-400 text-4xl mb-4"></i>
                <p class="text-red-400 text-lg font-semibold mb-2">Error loading municipal bond data</p>
                <p class="text-gray-400 text-sm mb-4">${error.message}</p>
                <button onclick="loadMuniData()" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg">Retry</button>
            </div>
        `;
    }
}

window.loadUsStocksData = loadUsStocksData;
window.loadMuniData = loadMuniData;
