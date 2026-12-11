// Shared Transaction Store utilizing LocalStorage with default mock records
// Supports live cross-component events and automated bank notification audit history

export const DEFAULT_TRANSACTIONS = [
  { 
    id: 101, 
    date: '2026-09-26', 
    time: 'Today, 09:42', 
    name: 'Adobe Creative Cloud', 
    merchant: 'Adobe Creative Cloud', 
    category: 'Bills & Utilities', 
    amount: -1450.00, 
    method: 'VISA •••• 9286 (Smart Card)', 
    icon: '🎨', 
    isIncome: false, 
    notes: 'Monthly Creative Cloud All Apps subscription' 
  },
  { 
    id: 102, 
    date: '2026-09-26', 
    time: 'Today, 08:10', 
    name: 'Stripe Merchant Payout', 
    merchant: 'Stripe Payout', 
    category: 'Business & Sales', 
    amount: 18500.00, 
    method: 'Bank Direct Transfer', 
    icon: '💼', 
    isIncome: true, 
    notes: 'Web App Consulting retainer payout' 
  },
  { 
    id: 103, 
    date: '2026-09-25', 
    time: 'Sep 25, 10:22', 
    name: 'Office Supplies Inc', 
    merchant: 'Office Supplies Inc', 
    category: 'Shopping & Apparel', 
    amount: -750.00, 
    method: 'Mastercard •••• 4028 (Platinum)', 
    icon: '📎', 
    isIncome: false, 
    notes: 'Stationery and printer cartridges' 
  },
  { 
    id: 104, 
    date: '2026-09-24', 
    time: 'Sep 24, 18:30', 
    name: 'Nature Basket Supermarket', 
    merchant: 'Nature Basket Supermarket', 
    category: 'Food & Groceries', 
    amount: -3420.00, 
    method: 'VISA •••• 9286 (Smart Card)', 
    icon: '🛒', 
    isIncome: false, 
    notes: 'Weekly household groceries and organic produce' 
  },
  { 
    id: 105, 
    date: '2026-09-23', 
    time: 'Sep 23, 21:15', 
    name: 'Uber City Transit', 
    merchant: 'Uber City Transit', 
    category: 'Transport & Commute', 
    amount: -340.00, 
    method: 'UPI / Digital Wallet', 
    icon: '🚗', 
    isIncome: false, 
    notes: 'City center commute' 
  },
  { 
    id: 106, 
    date: '2026-09-22', 
    time: 'Sep 22, 13:40', 
    name: 'Blue Tokai Coffee Roasters', 
    merchant: 'Blue Tokai Coffee', 
    category: 'Entertainment & Leisure', 
    amount: -480.00, 
    method: 'VISA •••• 9286 (Smart Card)', 
    icon: '☕', 
    isIncome: false, 
    notes: 'Coffee with design client' 
  },
  { 
    id: 107, 
    date: '2026-09-21', 
    time: 'Sep 21, 16:00', 
    name: 'Nike Flagship Store', 
    merchant: 'Nike Flagship Store', 
    category: 'Shopping & Apparel', 
    amount: -4200.00, 
    method: 'Mastercard •••• 4028 (Platinum)', 
    icon: '👕', 
    isIncome: false, 
    notes: 'Running sneakers and training gear' 
  },
  { 
    id: 108, 
    date: '2026-09-20', 
    time: 'Sep 20, 11:20', 
    name: 'Cult.fit Gym Pass', 
    merchant: 'Cult.fit Gym Pass', 
    category: 'Health & Medical', 
    amount: -2500.00, 
    method: 'VISA •••• 9286 (Smart Card)', 
    icon: '🏋️', 
    isIncome: false, 
    notes: 'Monthly gym and fitness pass' 
  },
];

// Legacy clean-up: old demo records mentioning HDFC are hidden. Transactions the user
// saved from a Bank SMS are always kept, whichever bank sent the SMS.
const isLegacyHdfcRecord = (t) =>
  t?.source !== 'Bank SMS' && JSON.stringify(t).toLowerCase().includes('hdfc');

export function getStoredTransactions() {
  try {
    const saved = localStorage.getItem('smart_expenses_transactions');
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      // An empty array is a valid ledger (e.g. after undoing every entry): do not re-seed demo data
      if (Array.isArray(parsed)) {
        return parsed.filter((t) => t && typeof t === 'object' && !isLegacyHdfcRecord(t));
      }
    }
  } catch (err) {
    console.error('Failed to parse transactions from localStorage', err);
  }
  try {
    localStorage.setItem('smart_expenses_transactions', JSON.stringify(DEFAULT_TRANSACTIONS));
  } catch {}
  return DEFAULT_TRANSACTIONS;
}

export function saveTransaction(tx) {
  const current = getStoredTransactions();
  const updated = [tx, ...current];
  try {
    localStorage.setItem('smart_expenses_transactions', JSON.stringify(updated));
    window.dispatchEvent(new Event('smart_expenses_transactions_updated'));
  } catch (err) {
    console.error('Failed to save transaction to localStorage', err);
  }
  return updated;
}

export function deleteTransaction(txId) {
  const current = getStoredTransactions();
  const updated = current.filter((item) => item.id !== txId);
  try {
    localStorage.setItem('smart_expenses_transactions', JSON.stringify(updated));
    window.dispatchEvent(new Event('smart_expenses_transactions_updated'));
  } catch (err) {
    console.error('Failed to delete transaction from localStorage', err);
  }
  // Keep the Bank SMS history in step: an undone transaction is no longer listed as saved
  removeBankNotificationAuditEntry(txId);
  return updated;
}

const normalizeText = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Duplicate check for a transaction about to be saved.
 * Returns { kind: 'exact', match } when the same SMS (or the same bank reference number)
 * was already saved, { kind: 'similar', match } when a transaction with the same type,
 * amount, date and description exists, otherwise null.
 */
export function findDuplicateTransaction(candidate, transactions = getStoredTransactions()) {
  if (!candidate) return null;
  const exact = transactions.find((t) =>
    (candidate.smsFingerprint && t.smsFingerprint === candidate.smsFingerprint) ||
    (candidate.refNumber && t.refNumber && String(t.refNumber) === String(candidate.refNumber))
  );
  if (exact) return { kind: 'exact', match: exact };

  const amount = Math.abs(Number(candidate.amount) || 0);
  const similar = transactions.find((t) =>
    Boolean(t.isIncome) === Boolean(candidate.isIncome) &&
    Math.abs(Math.abs(Number(t.amount) || 0) - amount) < 0.005 &&
    t.date === candidate.date &&
    normalizeText(t.merchant || t.name) === normalizeText(candidate.merchant)
  );
  return similar ? { kind: 'similar', match: similar } : null;
}

// Bank Notification Audit Log
const BANK_AUDIT_LOG_KEY = 'smart_expenses_bank_notification_audit';

export function getBankNotificationAuditLog() {
  try {
    const saved = localStorage.getItem(BANK_AUDIT_LOG_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => item?.confirmed || !JSON.stringify(item).toLowerCase().includes('hdfc'));
      }
    }
  } catch (err) {
    console.error('Failed to load bank notification audit', err);
  }
  return [];
}

export function saveBankNotificationAuditLog(logItem) {
  try {
    const current = getBankNotificationAuditLog();
    const updated = [logItem, ...current].slice(0, 50); // Keep last 50
    localStorage.setItem(BANK_AUDIT_LOG_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('smart_expenses_bank_audit_updated', { detail: updated }));
    return updated;
  } catch (err) {
    console.error('Failed to save bank notification audit', err);
    return [];
  }
}

export function removeBankNotificationAuditEntry(txId) {
  if (txId === undefined || txId === null) return;
  try {
    const current = getBankNotificationAuditLog();
    const updated = current.filter((item) => item.txId !== txId);
    if (updated.length !== current.length) {
      localStorage.setItem(BANK_AUDIT_LOG_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('smart_expenses_bank_audit_updated', { detail: updated }));
    }
  } catch (err) {
    console.error('Failed to update bank notification audit', err);
  }
}

export function clearBankNotificationAuditLog() {
  try {
    localStorage.removeItem(BANK_AUDIT_LOG_KEY);
    window.dispatchEvent(new CustomEvent('smart_expenses_bank_audit_updated', { detail: [] }));
  } catch {}
}

// Dispatches a global bank notification event for in-app floating banner & audio
export function broadcastBankNotification(parsedTx, source = 'Bank SMS') {
  window.dispatchEvent(new CustomEvent('smart_expenses_bank_notification_received', {
    detail: {
      ...parsedTx,
      source
    }
  }));
}
