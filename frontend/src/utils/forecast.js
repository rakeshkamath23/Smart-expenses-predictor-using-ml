/**
 * forecast.js
 * Next-month expense forecast from the saved transactions.
 *
 * 1. Sends the expense history to the Django backend (/api/predictions/forecast/), which
 *    trains a scikit-learn Random Forest (see backend/apps/predictions/ml.py).
 * 2. If the backend cannot be reached, the same weighted-moving-average baseline the backend
 *    uses for short histories is computed here, and the result says so (engine: 'browser').
 * No figure is invented: with no history the forecast is ₹0 and accuracy is "not available".
 */
import api from '../api/axios';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** '2026-12' -> 'December 2026' */
export function monthLabel(key) {
  if (!key) return '—';
  const [y, m] = key.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** '2026-12' -> 'Dec' */
export function shortMonthLabel(key) {
  if (!key) return '';
  return MONTH_NAMES[Number(key.split('-')[1]) - 1].slice(0, 3);
}

/** Days in a 'YYYY-MM' month */
export function daysInMonth(key) {
  if (!key) return 30;
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function nextMonthKey(key) {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** Only the fields the model needs (no notes, account references or SMS text leave the browser) */
export function toForecastPayload(transactions = []) {
  return transactions
    .filter((t) => t && !t.isIncome && typeof t.date === 'string')
    .map((t) => ({ date: t.date.slice(0, 10), amount: -Math.abs(Number(t.amount) || 0), isIncome: false, category: t.category || 'Other Expenses' }));
}

/** month -> category -> total, with zero-filled months between the first and last month */
function monthlyGrid(payload) {
  const totals = {};
  const categories = new Set();
  for (const t of payload) {
    const amount = Math.abs(t.amount);
    if (!amount || !/^\d{4}-\d{2}/.test(t.date)) continue;
    const key = t.date.slice(0, 7);
    totals[key] = totals[key] || {};
    totals[key][t.category] = (totals[key][t.category] || 0) + amount;
    categories.add(t.category);
  }
  const keys = Object.keys(totals).sort();
  if (keys.length === 0) return { months: [], categories: [], totals };
  const months = [keys[0]];
  while (months[months.length - 1] < keys[keys.length - 1]) months.push(nextMonthKey(months[months.length - 1]));
  return { months, categories: [...categories].sort(), totals };
}

function weightedAverage(months, categories, totals) {
  const weights = [3, 2, 1];
  const result = {};
  for (const cat of categories) {
    const recent = months.slice(-3).reverse().map((m) => totals[m]?.[cat] || 0);
    const w = weights.slice(0, recent.length);
    result[cat] = recent.reduce((s, v, i) => s + v * w[i], 0) / w.reduce((a, b) => a + b, 0);
  }
  return result;
}

const round2 = (n) => Math.round(n * 100) / 100;

/** In-browser fallback forecast (same output shape as the backend) */
export function computeBrowserForecast(transactions = []) {
  const payload = toForecastPayload(transactions);
  const { months, categories, totals } = monthlyGrid(payload);
  if (months.length === 0) {
    return {
      engine: 'browser', model: 'No expense history', predicted_month: null, last_month: null,
      last_month_total: 0, predicted_total: 0, interval: [0, 0], categories: [], history: [],
      training: { transactions: 0, months: 0, rows: 0 }, metrics: null
    };
  }

  const last = months[months.length - 1];
  const predictions = weightedAverage(months, categories, totals);
  const predictedTotal = Object.values(predictions).reduce((a, b) => a + b, 0);
  const monthTotals = months.map((m) => Object.values(totals[m] || {}).reduce((a, b) => a + b, 0));
  const mean = monthTotals.reduce((a, b) => a + b, 0) / monthTotals.length;
  const spread = monthTotals.length > 1
    ? 1.96 * Math.sqrt(monthTotals.reduce((s, v) => s + (v - mean) ** 2, 0) / monthTotals.length)
    : predictedTotal * 0.1;

  // Hold-out accuracy: forecast the latest month from the earlier ones
  let metrics = null;
  if (months.length >= 3) {
    const earlier = months.slice(0, -1);
    const backtest = weightedAverage(earlier, categories, totals);
    const actual = categories.map((c) => totals[last]?.[c] || 0);
    const predicted = categories.map((c) => backtest[c] || 0);
    if (actual.length >= 2) {
      const avg = actual.reduce((a, b) => a + b, 0) / actual.length;
      const ssTot = actual.reduce((s, v) => s + (v - avg) ** 2, 0);
      const ssRes = actual.reduce((s, v, i) => s + (v - predicted[i]) ** 2, 0);
      metrics = {
        r2: ssTot > 0 ? round2(1 - ssRes / ssTot) : null,
        mae: round2(actual.reduce((s, v, i) => s + Math.abs(v - predicted[i]), 0) / actual.length),
        evaluated_month: last
      };
    }
  }

  return {
    engine: 'browser',
    model: 'Weighted Moving Average',
    predicted_month: nextMonthKey(last),
    last_month: last,
    last_month_total: round2(monthTotals[monthTotals.length - 1]),
    predicted_total: round2(predictedTotal),
    interval: [round2(Math.max(0, predictedTotal - spread)), round2(predictedTotal + spread)],
    categories: Object.entries(predictions)
      .map(([category, predicted]) => ({ category, predicted: round2(predicted) }))
      .sort((a, b) => b.predicted - a.predicted),
    history: months.map((m, i) => ({ month: m, total: round2(monthTotals[i]) })),
    training: { transactions: payload.length, months: months.length, rows: Math.max(0, (months.length - 1) * categories.length) },
    metrics
  };
}

/** Forecast from the scikit-learn backend, falling back to the in-browser model */
export async function requestForecast(transactions = []) {
  try {
    const res = await api.post('/predictions/forecast/', { transactions: toForecastPayload(transactions) }, { timeout: 8000 });
    if (res?.data && typeof res.data.predicted_total === 'number') {
      return { ...res.data, engine: 'scikit-learn' };
    }
  } catch {
    // backend not running / unreachable: use the in-browser model below
  }
  return computeBrowserForecast(transactions);
}
