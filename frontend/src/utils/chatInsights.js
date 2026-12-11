/**
 * chatInsights.js
 * Builds the AI Copilot replies from the user's own saved data (transactions, budget cap,
 * forecast). Nothing here invents a figure: when there is no data, the reply says so.
 */
import { getStoredTransactions } from './transactionStore';
import { calculateWalletSummary, absAmount, isCredit, monthKey, formatINR } from './walletBalance';
import { computeBrowserForecast, monthLabel } from './forecast';

const DEFAULT_BUDGET = 20000;

export function getBudgetCap() {
  const value = parseFloat(localStorage.getItem('smart_expenses_budget_limit'));
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_BUDGET;
}

const inr = (n) => `₹${formatINR(n)}`;

/** Live figures for the chat side panels */
export function getChatSnapshot(transactions = getStoredTransactions()) {
  const summary = calculateWalletSummary(transactions);
  const forecast = computeBrowserForecast(transactions);
  const savedThisMonth = summary.monthNet > 0 ? summary.monthNet : 0;
  return {
    balance: summary.balance,
    transactionCount: transactions.length,
    savedThisMonth,
    topCategories: summary.categoryBreakdown.slice(0, 2),
    r2: forecast.metrics?.r2 ?? null
  };
}

/** Forecast reply. `forecast` is the result of requestForecast / computeBrowserForecast. */
export function forecastReply(forecast) {
  if (!forecast || !forecast.predicted_month) {
    return '📊 **Expense Forecast**\n\nThere are no saved expenses yet, so there is nothing to forecast from. Add a few expenses (or paste a bank SMS on Add Expense) and ask again.';
  }
  const total = forecast.predicted_total || 0;
  const lines = (forecast.categories || [])
    .filter((c) => c.predicted > 0)
    .slice(0, 6)
    .map((c) => `  - ${c.category}: ${inr(c.predicted)} (${total > 0 ? ((c.predicted / total) * 100).toFixed(1) : '0.0'}%)`);
  const engine = forecast.engine === 'scikit-learn'
    ? `scikit-learn backend (${forecast.model})`
    : `${forecast.model} in the browser (the Django ML backend was not reachable)`;
  const accuracy = forecast.metrics && forecast.metrics.r2 !== null && forecast.metrics.r2 !== undefined
    ? `R² = ${forecast.metrics.r2} | MAE = ${inr(forecast.metrics.mae)} on ${monthLabel(forecast.metrics.evaluated_month)}`
    : 'Accuracy needs at least 3 months of history to measure';
  return `📊 **Expense Forecast (${monthLabel(forecast.predicted_month)})**\n\nBased on ${forecast.training.transactions} saved expense${forecast.training.transactions === 1 ? '' : 's'} across ${forecast.training.months} month${forecast.training.months === 1 ? '' : 's'}:\n\n• **Predicted Total Spend**: ${inr(total)} (range ${inr(forecast.interval[0])} – ${inr(forecast.interval[1])})\n• **Category Forecast Breakdown**:\n${lines.length ? lines.join('\n') : '  - No category data'}\n\n⚡ **Engine**: ${engine}\n📏 **Accuracy**: ${accuracy}`;
}

/** Expenses in the last 30 days that are well above the user's typical spend in that category */
export function anomalyReply(transactions = getStoredTransactions(), now = new Date()) {
  const expenses = transactions.filter((t) => !isCredit(t) && absAmount(t) > 0 && typeof t.date === 'string');
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  const recent = expenses.filter((t) => t.date.slice(0, 10) >= cutoffKey);

  if (recent.length === 0) {
    return '🔍 **Spending Anomaly Check**\n\nNo expenses were saved in the last 30 days, so there is nothing to scan.';
  }

  const byCategory = {};
  for (const t of expenses) (byCategory[t.category || 'Other Expenses'] ||= []).push(absAmount(t));

  const flagged = [];
  for (const t of recent) {
    const values = byCategory[t.category || 'Other Expenses'];
    if (values.length < 3) continue;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
    const amount = absAmount(t);
    if (sd > 0 && amount > mean + 2 * sd) flagged.push({ t, ratio: amount / mean });
  }
  flagged.sort((a, b) => b.ratio - a.ratio);

  const total = recent.reduce((s, t) => s + absAmount(t), 0);
  const largest = [...recent].sort((a, b) => absAmount(b) - absAmount(a))[0];
  const header = `🔍 **Spending Anomaly Check (last 30 days)**\n\nScanned ${recent.length} expense${recent.length === 1 ? '' : 's'} totalling ${inr(total)}. An expense is flagged when it is more than 2 standard deviations above your average for that category.\n\n`;

  if (flagged.length === 0) {
    return `${header}✅ No unusual spikes found.\n\nLargest single expense: **${inr(absAmount(largest))}** at "${largest.merchant || 'Unknown'}" (${largest.category}) on ${largest.date.slice(0, 10)}.`;
  }
  const items = flagged.slice(0, 5).map(({ t, ratio }, i) =>
    `${i + 1}. **${inr(absAmount(t))}** at "${t.merchant || 'Unknown'}" (${t.category}) on ${t.date.slice(0, 10)}: ${ratio.toFixed(1)}x your average ${t.category} expense.`
  );
  return `${header}${items.join('\n')}`;
}

/** Budget usage for the current calendar month, against the cap saved on Budget Plan */
export function budgetReply(transactions = getStoredTransactions(), now = new Date()) {
  const cap = getBudgetCap();
  const month = monthKey(now);
  const spent = transactions
    .filter((t) => !isCredit(t) && typeof t.date === 'string' && t.date.startsWith(month))
    .reduce((s, t) => s + absAmount(t), 0);
  const pct = cap > 0 ? (spent / cap) * 100 : 0;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = lastDay - now.getDate() + 1;
  const remaining = cap - spent;
  const daily = remaining > 0 ? remaining / daysLeft : 0;

  const categories = {};
  for (const t of transactions) {
    if (isCredit(t) || typeof t.date !== 'string' || !t.date.startsWith(month)) continue;
    const c = t.category || 'Other Expenses';
    categories[c] = (categories[c] || 0) + absAmount(t);
  }
  const top = Object.entries(categories).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([c, v]) => `- ${c}: ${inr(v)} (${spent > 0 ? ((v / spent) * 100).toFixed(0) : 0}% of this month's spend)`);

  const status = remaining < 0
    ? `⚠️ You are **${inr(-remaining)} over** your monthly budget.`
    : pct >= 70
      ? `⚠️ You have used ${pct.toFixed(0)}% of your budget. Keep daily spending under **${inr(daily)}** for the rest of the month.`
      : `✅ On track. You can spend up to **${inr(daily)}/day** for the remaining ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`;

  return `🎯 **Budget Check (${monthLabel(month)})**\n\n• **Monthly Budget**: ${inr(cap)} | **Spent So Far**: ${inr(spent)} (${pct.toFixed(0)}%)\n• **Days Remaining**: ${daysLeft}\n\n${status}\n\n**Where the money went**:\n${top.length ? top.join('\n') : '- No expenses saved this month yet'}\n\nYou can change the budget on the Budget Plan page.`;
}

/** Transactions above an amount (e.g. "over ₹3,000"), optionally by method and within the last N days */
export function largeTransactionsReply(transactions = getStoredTransactions(), text = '', now = new Date()) {
  const lower = text.toLowerCase();
  const amountMatch = /(?:over|above)\s*₹?\s*([\d,]+(?:\.\d+)?)/.exec(lower);
  const threshold = amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 3000;
  const daysMatch = /last\s+(\d+)\s+days?/.exec(lower);
  const days = daysMatch ? parseInt(daysMatch[1], 10) : null;
  const methodFilter = ['upi', 'card', 'cash', 'neft', 'imps'].find((m) => new RegExp(`\\b${m}\\b`).test(lower));

  let cutoffKey = null;
  if (days) {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - days);
    cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  }

  const matches = transactions
    .filter((t) => !isCredit(t) && absAmount(t) > threshold && typeof t.date === 'string')
    .filter((t) => !cutoffKey || t.date.slice(0, 10) >= cutoffKey)
    .filter((t) => !methodFilter || String(t.method || '').toLowerCase().includes(methodFilter))
    .sort((a, b) => absAmount(b) - absAmount(a));

  const scope = [
    `over ${inr(threshold)}`,
    methodFilter ? `paid via ${methodFilter.toUpperCase()}` : null,
    days ? `in the last ${days} days` : null
  ].filter(Boolean).join(' ');

  if (matches.length === 0) return `💳 **High-Value Expenses**\n\nNo saved expenses ${scope}.`;
  const rows = matches.slice(0, 10).map((t, i) => `${i + 1}. **${inr(absAmount(t))}** at "${t.merchant || 'Unknown'}" (${t.category}, ${t.method || 'Unknown method'}) on ${t.date.slice(0, 10)}`);
  const total = matches.reduce((s, t) => s + absAmount(t), 0);
  return `💳 **High-Value Expenses ${scope}**\n\n${rows.join('\n')}${matches.length > 10 ? `\n…and ${matches.length - 10} more` : ''}\n\n**Total**: ${inr(total)} across ${matches.length} expense${matches.length === 1 ? '' : 's'}.`;
}

/** Savings suggestions from this month's actual spend (falls back to all-time when the month is empty) */
export function savingsReply(transactions = getStoredTransactions(), now = new Date()) {
  const summary = calculateWalletSummary(transactions, undefined, now);
  const month = monthKey(now);
  const thisMonth = transactions.filter((t) => !isCredit(t) && typeof t.date === 'string' && t.date.startsWith(month));
  const pool = thisMonth.length ? thisMonth : transactions.filter((t) => !isCredit(t));
  if (pool.length === 0) {
    return '💡 **Savings Suggestions**\n\nThere are no saved expenses yet, so there is nothing to analyse. Add some expenses and ask again.';
  }
  const byCategory = {};
  for (const t of pool) {
    const c = t.category || 'Other Expenses';
    byCategory[c] = (byCategory[c] || 0) + absAmount(t);
  }
  const essentials = new Set(['Bills & Utilities', 'Health & Medical', 'Education & Courses']);
  const discretionary = Object.entries(byCategory).filter(([c]) => !essentials.has(c)).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const period = thisMonth.length ? `this month (${monthLabel(month)})` : 'across all saved expenses';
  const tips = discretionary.map(([c, v], i) => `${i + 1}. **${c}**: ${inr(v)} spent ${period}. Trimming 15% saves about **${inr(v * 0.15)}**.`);
  const potential = discretionary.reduce((s, [, v]) => s + v * 0.15, 0);
  const rate = summary.monthlySavingsRate === null
    ? 'No income has been recorded this month, so a savings rate cannot be calculated yet.'
    : `Your savings rate this month is **${summary.monthlySavingsRate.toFixed(1)}%** (income ${inr(summary.monthlyIncome)}, expenses ${inr(summary.monthlyExpenses)}).`;
  return `💡 **Savings Suggestions**\n\n${rate}\n\n${tips.length ? tips.join('\n') : 'All of your spending is in essential categories (bills, health, education).'}${potential > 0 ? `\n\nTogether that is about **${inr(potential)}** a month.` : ''}`;
}

export const LOG_TRANSACTION_REPLY = '💳 **Recording a Transaction**\n\nThe Copilot does not save transactions from chat, so nothing has been recorded. To add one:\n\n1. Open **Add Expense** (left sidebar).\n2. Enter the amount, category, payment method and date, or paste a bank SMS on the **Bank SMS** tab.\n3. Review the preview and confirm. Your wallet balance and dashboard update immediately.';

export const MODEL_CODE_REPLY = 'Here is the forecasting pipeline used by the Django backend (`backend/apps/predictions/ml.py`, served at `POST /api/predictions/forecast/`). It is a simplified excerpt:';

export const MODEL_CODE = `import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

def build_forecast(transactions):
    # 1. Expenses only, summed per (month, category); missing months filled with 0
    df = pd.DataFrame(transactions)
    df = df[~df['isIncome']]
    df['month'] = pd.to_datetime(df['date']).dt.to_period('M')
    grid = df.pivot_table(index='month', columns='category', values='amount',
                          aggfunc=lambda s: s.abs().sum(), fill_value=0)

    # 2. Features per category: month of year, last two months, 3-month rolling mean
    long = grid.stack().rename('total').reset_index()
    g = long.groupby('category')['total']
    long['lag_1'] = g.shift(1)
    long['lag_2'] = g.shift(2)
    long['rolling_mean_3'] = g.transform(lambda s: s.shift(1).rolling(3, min_periods=1).mean())
    long['month_of_year'] = long['month'].dt.month
    X = pd.get_dummies(long.dropna(), columns=['category'])

    # 3. Random Forest when there is enough history, else a weighted moving average (3,2,1)
    model = RandomForestRegressor(n_estimators=200, random_state=42)
    model.fit(X.drop(columns=['month', 'total']), X['total'])

    # 4. Predict next month per category; 95% band from the per-tree totals (2.5th/97.5th pct)
    ...`;
