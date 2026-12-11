/**
 * walletBalance.js
 * Live wallet balance calculated from the saved transactions (no hardcoded figures).
 *
 *   Current Balance = Initial Balance + Total Credits - Total Debits
 *
 * The initial (opening) balance is stored in localStorage and defaults to ₹50,000.
 */

const INITIAL_BALANCE_KEY = 'smart_expenses_initial_balance';
export const DEFAULT_INITIAL_BALANCE = 50000;
export const WALLET_UPDATED_EVENT = 'smart_expenses_wallet_updated';

export function getInitialBalance() {
  try {
    const raw = localStorage.getItem(INITIAL_BALANCE_KEY);
    if (raw !== null) {
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 0) return value;
    }
  } catch {
    // ignore and fall back to the default
  }
  return DEFAULT_INITIAL_BALANCE;
}

/** Saves the opening balance. Returns false when the value is not a valid non-negative amount. */
export function setInitialBalance(value) {
  const num = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(num) || num < 0) return false;
  try {
    localStorage.setItem(INITIAL_BALANCE_KEY, String(num));
    window.dispatchEvent(new Event(WALLET_UPDATED_EVENT));
    return true;
  } catch {
    return false;
  }
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Credit or debit, decided by the isIncome flag (amounts are stored signed but we never trust the sign alone) */
export const isCredit = (tx) => Boolean(tx?.isIncome);
export const absAmount = (tx) => Math.abs(Number(tx?.amount) || 0);

/** 'YYYY-MM' for the local calendar month of a Date */
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export const CATEGORY_ICONS = {
  'Food & Groceries': '🛒',
  'Shopping & Apparel': '🛍',
  'Transport & Commute': '🚗',
  'Health & Medical': '💖',
  'Bills & Utilities': '💡',
  'Entertainment & Leisure': '🎬',
  'Education & Courses': '📚',
  'Other Expenses': '📦'
};

/**
 * Computes every wallet figure shown on Wallet & Overview from the transaction list.
 */
export function calculateWalletSummary(transactions = [], initialBalance = getInitialBalance(), now = new Date()) {
  const currentMonth = monthKey(now);
  let totalCredits = 0;
  let totalDebits = 0;
  let monthlyIncome = 0;
  let monthlyExpenses = 0;
  const categoryTotals = {};

  for (const tx of transactions) {
    const amount = absAmount(tx);
    if (!amount) continue;
    const inMonth = typeof tx.date === 'string' && tx.date.startsWith(currentMonth);

    if (isCredit(tx)) {
      totalCredits += amount;
      if (inMonth) monthlyIncome += amount;
    } else {
      totalDebits += amount;
      if (inMonth) monthlyExpenses += amount;
      const cat = tx.category || 'Other Expenses';
      categoryTotals[cat] = (categoryTotals[cat] || 0) + amount;
    }
  }

  const balance = round2(initialBalance + totalCredits - totalDebits);
  const monthNet = round2(monthlyIncome - monthlyExpenses);
  const openingOfMonth = round2(balance - monthNet);

  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([category, amount]) => ({
      category,
      amount: round2(amount),
      icon: CATEGORY_ICONS[category] || '📦',
      pct: totalDebits > 0 ? (amount / totalDebits) * 100 : 0
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    initialBalance: round2(initialBalance),
    totalCredits: round2(totalCredits),
    totalDebits: round2(totalDebits),
    balance,
    monthlyIncome: round2(monthlyIncome),
    monthlyExpenses: round2(monthlyExpenses),
    monthNet,
    // Savings rate = share of this month's income that was not spent (null when there is no income yet)
    monthlySavingsRate: monthlyIncome > 0 ? (monthNet / monthlyIncome) * 100 : null,
    // Balance change this month relative to the balance at the start of the month
    monthChangePct: openingOfMonth > 0 ? (monthNet / openingOfMonth) * 100 : null,
    monthLabel: now.toLocaleString('en-IN', { month: 'long', year: 'numeric' }),
    categoryBreakdown
  };
}

/** Balance after applying one more transaction (used for the confirmation preview) */
export function projectBalance(currentBalance, amount, isIncome) {
  const value = Math.abs(Number(amount) || 0);
  return round2(currentBalance + (isIncome ? value : -value));
}

/** Indian-format currency string, e.g. 101750 -> "1,01,750.00" */
export function formatINR(value) {
  return Math.abs(Number(value) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/** Sort newest first by transaction date, then by save time (id) */
export function sortByDateDesc(transactions = []) {
  return [...transactions].sort((a, b) => {
    const da = a.date || '';
    const db = b.date || '';
    if (da !== db) return da < db ? 1 : -1;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });
}
