/**
 * Smart Expenses - Bank SMS & UPI Alert Parser Engine
 * Handles real-world banking SMS formats (SBI, ICICI, Axis, Kotak, Paytm, PhonePe, GPay, CRED, etc.)
 * Provides audio chimes, native desktop notification helpers, and smart bank detection.
 */

// Keyword mappings for auto-categorization
export const CATEGORY_KEYWORDS = {
  'Food & Groceries': [
    'swiggy', 'zomato', 'blinkit', 'zepto', 'instamart', 'supermarket', 'groceries',
    'nature basket', 'mcdonalds', 'kfc', 'dominos', 'pizza', 'starbucks', 'cafe',
    'coffee', 'blue tokai', 'restaurant', 'dining', 'bakery', 'subway', 'burger',
    'bigbasket', 'food', 'eats', 'chai', 'eatclub', 'faasos', 'haldiram'
  ],
  'Shopping & Apparel': [
    'amazon', 'flipkart', 'myntra', 'zara', 'h&m', 'ajio', 'nike', 'adidas',
    'uniqlo', 'retail', 'clothing', 'fashion', 'mall', 'electronics', 'apple',
    'croma', 'reliance digital', 'shopping', 'store', 'meesho', 'nykaa', 'tata cliq'
  ],
  'Transport & Commute': [
    'uber', 'ola', 'rapido', 'metro', 'irctc', 'railways', 'indigo', 'air india',
    'flight', 'airline', 'fuel', 'petrol', 'diesel', 'shell', 'hpcl', 'bpcl',
    'indian oil', 'toll', 'fastag', 'transit', 'cab', 'makemytrip', 'redbus'
  ],
  'Health & Medical': [
    'apollo', 'pharmeasy', '1mg', 'netmeds', 'medplus', 'pharmacy', 'hospital',
    'clinic', 'cult.fit', 'cultfit', 'gym', 'fitness', 'doctor', 'healthcare',
    'medical', 'dental', 'diagnostic', 'pathology'
  ],
  'Bills & Utilities': [
    'bescom', 'electricity', 'power', 'water', 'gas', 'tata play', 'airtel',
    'jio', 'vi', 'vodafone', 'broadband', 'act fibernet', 'recharge', 'utility',
    'bill desk', 'billdesk', 'dth', 'adani electricity', 'cesc', 'indane'
  ],
  'Entertainment & Leisure': [
    'netflix', 'spotify', 'hotstar', 'disney', 'prime video', 'youtube', 'bookmyshow',
    'pvr', 'inox', 'cinema', 'theatre', 'steam', 'playstation', 'gaming', 'audible'
  ],
  'Education & Courses': [
    'coursera', 'udemy', 'edx', 'upgrad', 'college', 'school', 'university',
    'tuition', 'fee', 'books', 'kindle', 'learning', 'unacademy', 'byju'
  ],
  'Salary / Payroll': [
    'salary', 'payroll', 'wages', 'stipend', 'employer', 'infosys', 'tcs', 'wipro', 'google', 'microsoft'
  ],
  'Business & Sales': [
    'client payout', 'retainer', 'consulting', 'invoice payment', 'stripe payout', 'razorpay', 'upwork'
  ],
  'Investments & Returns': [
    'zerodha', 'groww', 'dividend', 'mutual fund', 'sip', 'interest credited', 'kuvera', 'coinbase', 'binance'
  ]
};

// Known banks and payment providers metadata
export const BANK_DIRECTORY = {
  sbi: { name: 'State Bank of India', code: 'SBIINB', icon: '🏦', color: '#0369a1', badgeColor: '#0ea5e9' },
  icici: { name: 'ICICI Bank', code: 'ICICIB', icon: '💎', color: '#9a3412', badgeColor: '#f97316' },
  axis: { name: 'Axis Bank', code: 'AXISBK', icon: '🔴', color: '#881337', badgeColor: '#f43f5e' },
  kotak: { name: 'Kotak Mahindra Bank', code: 'KOTAKB', icon: '🟡', color: '#854d0e', badgeColor: '#eab308' },
  pnb: { name: 'Punjab National Bank', code: 'PNBSMS', icon: '🏛️', color: '#713f12', badgeColor: '#ca8a04' },
  bob: { name: 'Bank of Baroda', code: 'BOBSMS', icon: '🟠', color: '#c2410c', badgeColor: '#fb923c' },
  phonepe: { name: 'PhonePe UPI', code: 'PHONEPE', icon: '🟣', color: '#581c87', badgeColor: '#a855f7' },
  gpay: { name: 'Google Pay', code: 'GPAY', icon: '🔵', color: '#1d4ed8', badgeColor: '#60a5fa' },
  paytm: { name: 'Paytm Payments Bank', code: 'PAYTM', icon: '🔷', color: '#0e7490', badgeColor: '#06b6d4' },
  cred: { name: 'CRED Club', code: 'CREDPAY', icon: '⚡', color: '#111827', badgeColor: '#6366f1' },
};

// Ready-made realistic bank SMS samples for user testing & instant live simulation
export const BANK_SMS_SAMPLES = [
  {
    bankKey: 'sbi',
    bank: 'State Bank of India',
    sender: 'AD-SBIINB',
    tag: 'UPI Food Delivery (Swiggy)',
    icon: '🍔',
    category: 'Food & Groceries',
    amount: 540.00,
    merchant: 'Swiggy Bangalore',
    sms: 'Dear SBI Customer, A/c *4028 debited by Rs 540.00 on 23-Oct-26 info UPI-SWIGGY-BANGALORE. Avl Bal Rs 38,420.00. Ref 482910.'
  },
  {
    bankKey: 'sbi',
    bank: 'State Bank of India',
    sender: 'AD-SBIINB',
    tag: 'Fitness / Gym Pass',
    icon: '🏋️',
    category: 'Health & Medical',
    amount: 2500.00,
    merchant: 'Cult.fit Healthcare',
    sms: 'Dear SBI Customer, A/c *4028 debited by Rs 2,500.00 on 22-Oct-26 transfer to CULT.FIT HEALTHCARE. Avl Bal Rs 52,100.00. Ref: 4892019'
  },
  {
    bankKey: 'phonepe',
    bank: 'PhonePe / GPay',
    sender: 'BP-PHONEPE',
    tag: 'Artisan Cafe Dining',
    icon: '☕',
    category: 'Food & Groceries',
    amount: 380.00,
    merchant: 'Blue Tokai Coffee Roasters',
    sms: 'Paid ₹380.00 to Blue Tokai Coffee Roasters using UPI. UPI transaction ID 428910283. Google Pay ref 9283.'
  },
  {
    bankKey: 'icici',
    bank: 'ICICI Bank',
    sender: 'BZ-ICICIB',
    tag: 'Electricity Utility Bill',
    icon: '💡',
    category: 'Bills & Utilities',
    amount: 3420.00,
    merchant: 'Bescom Electricity Bill',
    sms: 'Acct XX102 debited with INR 3,420.00 on 21-Oct-26. Info: BESCOM ELECTRICITY BILL. Avl Bal: INR 78,500.00. UTR: 89301928'
  },
  {
    bankKey: 'axis',
    bank: 'Axis Bank Card',
    sender: 'CP-AXISBK',
    tag: 'Ride Transit / Commute',
    icon: '🚗',
    category: 'Transport & Commute',
    amount: 340.00,
    merchant: 'Uber Trip',
    sms: 'Alert: INR 340.00 spent on Axis Bank Card ending 9286 at UBER TRIP on 20-Oct-26. Avl limit: INR 1,24,500. Ref 928104.'
  },
  {
    bankKey: 'axis',
    bank: 'Amazon / Axis',
    sender: 'CP-AXISBK',
    tag: 'E-Commerce Shopping',
    icon: '📦',
    category: 'Shopping & Apparel',
    amount: 1899.00,
    merchant: 'Amazon India Retail',
    sms: 'Transaction Alert: Rs 1,899.00 spent on Card ending 9286 at AMAZON INDIA RETAIL on 19-Oct-26. Ref: 82019482.'
  },
  {
    bankKey: 'kotak',
    bank: 'Kotak Mahindra Bank',
    sender: 'VK-KOTAKB',
    tag: 'Weekend Dining Pizza',
    icon: '🍕',
    category: 'Food & Groceries',
    amount: 620.00,
    merchant: 'Dominos Pizza',
    sms: 'Your Kotak Bank A/c XX4028 is debited for Rs 620.00 towards DOMINOS PIZZA on 18-Oct-26. Bal: Rs 19,450.00'
  },
  {
    bankKey: 'icici',
    bank: 'Salary Payroll Credit',
    sender: 'BZ-ICICIB',
    tag: 'Income (Credit)',
    icon: '💼',
    category: 'Salary / Payroll',
    amount: 68500.00,
    merchant: 'Tech Labs Pvt Ltd Payroll',
    sms: 'Your ICICI Bank A/c **9286 is credited by INR 68,500.00 on 01-Oct-26 towards MONTHLY SALARY PAYROLL from TECH LABS PVT LTD. Avl bal: Rs 1,06,920.00'
  }
];

// Ready-made demonstration SMS texts (Bank SMS demo mode).
// The date is filled with today's date so the transaction always falls in the
// current month and is reflected in the Monthly Income / Expenses figures.
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatSmsDate(date = new Date()) {
  return `${String(date.getDate()).padStart(2, '0')}-${SHORT_MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

export const DEMO_SMS = {
  salary: (date = new Date()) =>
    `Dear Customer, Your A/C XX1234 has been credited with INR 40000.00 towards SALARY on ${formatSmsDate(date)}.`,
  expense: (date = new Date()) =>
    `Dear Customer, Your A/C XX1234 has been debited with INR 2500.00 towards AMAZON on ${formatSmsDate(date)}.`
};

/** Local (not UTC) YYYY-MM-DD for a Date object */
export function toLocalISODate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** True when the value is a real calendar date in YYYY-MM-DD form */
export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// Whole-word keyword matcher (prevents 'vi' matching "via", 'cred' matching "credited", etc.)
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRegexCache = new Map();
function containsWord(text, word) {
  let re = wordRegexCache.get(word);
  if (!re) {
    re = new RegExp(`(^|[^a-z0-9])${escapeRegex(word.toLowerCase())}($|[^a-z0-9])`, 'i');
    wordRegexCache.set(word, re);
  }
  return re.test(text);
}

/**
 * Detects bank identity from text or SMS sender ID
 */
export function detectBank(text = '', sender = '') {
  const combined = `${sender} ${text}`.toLowerCase();
  const has = (...words) => words.some((w) => containsWord(combined, w));

  if (has('sbi', 'sbiinb', 'state bank')) return BANK_DIRECTORY.sbi;
  if (has('icici', 'icicib')) return BANK_DIRECTORY.icici;
  if (has('axis', 'axisbk')) return BANK_DIRECTORY.axis;
  if (has('kotak', 'kotakb')) return BANK_DIRECTORY.kotak;
  if (has('pnb', 'pnbsms', 'punjab national')) return BANK_DIRECTORY.pnb;
  if (has('bob', 'bobsms', 'baroda')) return BANK_DIRECTORY.bob;
  if (has('phonepe')) return BANK_DIRECTORY.phonepe;
  if (has('gpay', 'google pay')) return BANK_DIRECTORY.gpay;
  if (has('paytm')) return BANK_DIRECTORY.paytm;
  if (has('cred', 'credpay')) return BANK_DIRECTORY.cred;

  return {
    name: 'Bank SMS',
    code: 'BANK-ALERT',
    icon: '🏦',
    color: '#1e293b',
    badgeColor: '#38bdf8'
  };
}

const INCOME_ONLY_CATEGORIES = ['Salary / Payroll', 'Business & Sales', 'Investments & Returns'];

/**
 * Automatically infers category based on merchant / description tokens.
 * The merchant is checked first, then the full SMS text.
 *   SALARY -> Salary / Payroll (income), AMAZON -> Shopping & Apparel,
 *   RESTAURANT -> Food & Groceries, FUEL -> Transport & Commute,
 *   ELECTRICITY -> Bills & Utilities, anything unknown -> Other Expenses / Other Income
 */
export function inferCategory(text, isIncome = false, merchant = '') {
  const sources = [merchant, text].filter(Boolean).map((s) => s.toLowerCase());

  if (isIncome) {
    for (const src of sources) {
      if (['salary', 'payroll', 'wages', 'stipend'].some((w) => containsWord(src, w))) return 'Salary / Payroll';
      if (['dividend', 'interest', 'mutual fund', 'zerodha', 'groww'].some((w) => containsWord(src, w))) return 'Investments & Returns';
      if (['client', 'consulting', 'stripe', 'razorpay', 'upwork', 'retainer'].some((w) => containsWord(src, w))) return 'Business & Sales';
    }
    return 'Other Income';
  }

  for (const src of sources) {
    for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
      if (INCOME_ONLY_CATEGORIES.includes(category)) continue;
      if (keywords.some((kw) => containsWord(src, kw))) return category;
    }
  }

  return 'Other Expenses';
}

const MONTH_INDEX = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

function buildISODate(year, month, day) {
  let y = Number(year);
  if (y < 100) y += 2000;
  const m = Number(month);
  const d = Number(day);
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

/**
 * Extracts the transaction date from SMS text.
 * Returns { date: 'YYYY-MM-DD' | null, raw: matched text | null }.
 * raw !== null && date === null means a date was present but is not a real calendar date.
 */
function extractDate(text) {
  // 01-Dec-2026, 01 Dec 2026, 1-December-26, 01Dec26
  const named = text.match(/\b(\d{1,2})[-/\s.]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/\s.,']*(\d{4}|\d{2})\b/i);
  if (named) {
    return { date: buildISODate(named[3], MONTH_INDEX[named[2].toLowerCase()], named[1]), raw: named[0] };
  }
  // 2026-12-01
  const iso = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    return { date: buildISODate(iso[1], iso[2], iso[3]), raw: iso[0] };
  }
  // 01/12/2026, 01-12-26 (Indian day-first format)
  const numeric = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (numeric) {
    return { date: buildISODate(numeric[3], numeric[2], numeric[1]), raw: numeric[0] };
  }
  return { date: null, raw: null };
}

/** Detects transaction direction from the first credit/debit keyword in the SMS */
function detectTransactionType(lower) {
  const debit = lower.search(/\b(debited|spent|paid|withdrawn|sent|deducted|purchase[ds]?)\b/);
  const credit = lower.search(/\b(credited|received|deposited|refunded|refund)\b/);
  if (debit === -1 && credit === -1) return null;
  if (debit === -1) return 'credit';
  if (credit === -1) return 'debit';
  return credit < debit ? 'credit' : 'debit';
}

const NUMBER_PATTERN = '([0-9][0-9,]*(?:\\.[0-9]{1,2})?)';

function toAmount(raw) {
  const value = parseFloat(String(raw).replace(/,/g, ''));
  return Number.isFinite(value) ? value : NaN;
}

/** Extracts the transaction amount, ignoring "Avl Bal" / "limit" figures */
function extractAmount(text) {
  const currencyRe = new RegExp(`(?:\\b(?:rs|inr)(?![a-z])\\.?|₹)\\s*${NUMBER_PATTERN}`, 'gi');
  let match;
  while ((match = currencyRe.exec(text)) !== null) {
    const before = text.slice(Math.max(0, match.index - 25), match.index).toLowerCase();
    if (/(bal(ance)?|limit|avl|available)\s*[:.-]?\s*(is\s*)?$/.test(before)) continue;
    const value = toAmount(match[1]);
    if (value > 0) return value;
  }

  const keywordRe = new RegExp(`\\b(?:debited|credited|spent|paid|withdrawn|received|deposited)\\s+(?:by|with|for|of)?\\s*${NUMBER_PATTERN}`, 'i');
  const kw = text.match(keywordRe);
  if (kw) {
    const value = toAmount(kw[1]);
    if (value > 0) return value;
  }
  return 0;
}

const MERCHANT_STOP = '(?=\\s+on\\s+(?:\\d|date)|\\s+(?:avl|ref|utr|bal|txn|via|using|from|for\\s+(?:rs|inr))\\b|[.,;](?:\\s|$)|$)';
const MERCHANT_PATTERNS = [
  new RegExp(`\\btowards\\s+(.+?)${MERCHANT_STOP}`, 'i'),
  new RegExp(`\\b(?:info|vpa)[:\\s-]+(.+?)${MERCHANT_STOP}`, 'i'),
  new RegExp(`\\bat\\s+(.+?)${MERCHANT_STOP}`, 'i'),
  new RegExp(`\\bto\\s+(?!your\\b|a\\/c\\b|ac\\b|acct\\b|account\\b)(.+?)${MERCHANT_STOP}`, 'i'),
  new RegExp(`\\bfrom\\s+(?!your\\b|a\\/c\\b|ac\\b|acct\\b|account\\b)(.+?)${MERCHANT_STOP}`, 'i')
];

function titleCase(words) {
  return words
    .map((w) => (w.length <= 2 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

/** Extracts merchant / transaction description */
function extractMerchant(text) {
  for (const pattern of MERCHANT_PATTERNS) {
    const match = text.match(pattern);
    if (!match || !match[1]) continue;
    const candidate = match[1]
      .replace(/^(upi|vpa|pos|bil|imps|neft)[\s*/_-]+/i, '')
      .replace(/[_/-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (candidate.length < 2 || /^(rs|inr|₹)?\s*[\d.,]+$/i.test(candidate)) continue;
    return titleCase(candidate.split(' ').slice(0, 5));
  }
  return '';
}

const ACCOUNT_PREFIX = '\\b(?:a\\/c|ac|acct|account|card)(?:\\s*(?:no\\.?|number|ending(?:\\s+(?:with|in))?))?\\s*[:#]?\\s*';

/** Masks an account / card number, keeping only the last 4 digits (e.g. XX1234) */
export function maskAccountRef(digits) {
  if (!digits) return null;
  const clean = String(digits).replace(/\D/g, '');
  if (!clean) return null;
  return `XX${clean.slice(-4)}`;
}

/** Removes full account / card numbers from SMS text before it is stored or displayed */
export function maskSensitiveText(text = '') {
  return String(text)
    .replace(new RegExp(`(${ACCOUNT_PREFIX})[*xX.]*\\s*(\\d{5,})`, 'gi'), (_, prefix, digits) => `${prefix}XX${digits.slice(-4)}`)
    .replace(/\b\d{12,19}\b/g, (digits) => `XXXX${digits.slice(-4)}`);
}

/** Stable fingerprint of an SMS used for duplicate detection */
export function smsFingerprint(text = '') {
  const normalized = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
  let hash = 5381;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = ((hash << 5) + hash + normalized.charCodeAt(i)) >>> 0;
  }
  return `sms_${hash.toString(16)}_${normalized.length}`;
}

export const MAX_TRANSACTION_AMOUNT = 10000000; // ₹1 crore sanity limit

/**
 * Main Bank SMS Parser
 * Returns null for empty input; otherwise an object with success, errors and warnings.
 * Nothing is saved here: the caller shows the result for review and confirmation.
 */
export function parseBankSMS(rawText, sender = '') {
  if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
    return null;
  }

  const text = rawText.trim().replace(/\s+/g, ' ');
  const lower = text.toLowerCase();
  const errors = [];
  const warnings = [];

  if (text.length < 20) {
    errors.push('This text is too short to be a bank transaction SMS.');
  }

  // 1. Credit or Debit
  const type = detectTransactionType(lower);
  if (!type) {
    errors.push('Could not find "credited" or "debited" (or similar) in the SMS, so the transaction type is unknown.');
  }
  const isIncome = type === 'credit';

  // 2. Amount
  const amount = extractAmount(text);
  if (!amount) {
    errors.push('No transaction amount found. The SMS should contain an amount such as "INR 2500.00" or "Rs 540".');
  } else if (amount > MAX_TRANSACTION_AMOUNT) {
    errors.push(`The amount ₹${amount.toLocaleString('en-IN')} is above the ₹1 crore limit for a single transaction.`);
  }

  // 3. Merchant / description
  let merchant = extractMerchant(text);
  if (!merchant) {
    merchant = isIncome ? 'Bank Credit' : 'Bank Debit';
    warnings.push('No merchant or description found. Please enter one before saving.');
  }

  // 4. Date
  const today = toLocalISODate(new Date());
  const { date: parsedDate, raw: rawDate } = extractDate(text);
  let date = parsedDate;
  if (rawDate && !parsedDate) {
    errors.push(`The date "${rawDate}" in the SMS is not a valid calendar date. Please correct it.`);
    date = today;
  } else if (!rawDate) {
    warnings.push("No date found in the SMS. Today's date has been used; you can change it.");
    date = today;
  } else if (date > today) {
    warnings.push(`The SMS date (${date}) is in the future. Please check it before saving.`);
  }

  // 5. Account reference (masked)
  const acctMatch = text.match(new RegExp(`${ACCOUNT_PREFIX}[*xX.]*\\s*(\\d{3,})`, 'i'));
  const last4 = acctMatch ? acctMatch[1].slice(-4) : null;
  const accountRef = maskAccountRef(last4);

  // 6. Payment method
  let method = 'Bank Direct Transfer (NEFT / IMPS)';
  if (/\bcard\b/.test(lower)) {
    method = last4 ? `Card •••• ${last4}` : 'Debit / Credit Card';
  } else if (/\bupi\b|phonepe|gpay|google pay|paytm/.test(lower)) {
    method = 'UPI / Digital Wallet (GPay, PhonePe, Paytm)';
  } else if (last4) {
    method = `Bank Account •••• ${last4}`;
  } else if (/\bcash\b/.test(lower)) {
    method = 'Cash / In-Hand';
  }

  // 7. Reference / UTR number
  let refNumber = null;
  const refMatch = text.match(/\b(?:ref(?:erence)?|utr|txn(?:\s*id)?|transaction\s+id|upi\s+ref)\b\.?\s*(?:no\.?|id|number)?\s*[:#-]?\s*([A-Za-z0-9]{6,22})/i);
  if (refMatch && /\d/.test(refMatch[1])) {
    refNumber = refMatch[1];
  }

  // 8. Available balance, if present (informational only)
  let availBalance = null;
  const balMatch = text.match(new RegExp(`\\b(?:avl|avail|available)?\\.?\\s*(?:bal|balance)\\b\\.?\\s*(?:is|:)?\\s*(?:rs\\.?|inr|₹)?\\s*${NUMBER_PATTERN}`, 'i'));
  if (balMatch) {
    const b = toAmount(balMatch[1]);
    if (!Number.isNaN(b)) availBalance = b;
  }

  // 9. Bank identity & category
  const bankInfo = detectBank(text, sender);
  const category = inferCategory(text, isIncome, merchant);

  // 10. Confidence (how many fields were found directly in the SMS)
  let confidence = 40;
  if (type) confidence += 20;
  if (amount) confidence += 20;
  if (!warnings.some((w) => w.startsWith('No merchant'))) confidence += 8;
  if (parsedDate) confidence += 8;
  if (accountRef || refNumber) confidence += 3;

  return {
    success: errors.length === 0,
    errors,
    warnings,
    type,
    amount,
    isIncome,
    merchant,
    category,
    method,
    date,
    refNumber,
    accountRef,
    cardOrAccount: last4,
    availBalance,
    bankName: bankInfo.name,
    bankIcon: bankInfo.icon,
    bankColor: bankInfo.color,
    bankBadgeColor: bankInfo.badgeColor,
    confidence: Math.min(confidence, 99),
    rawText: maskSensitiveText(text),
    fingerprint: smsFingerprint(text),
    timestamp: new Date().toISOString()
  };
}

/**
 * Web Audio API synthesizer for playing a subtle luxury crystal chime
 * Triggered automatically when bank message arrives
 */
export function playNotificationSound() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();

    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const now = ctx.currentTime;

    // First tone (880 Hz - A5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.25, now + 0.03);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.36);

    // Second chime overtone (1318.5 Hz - E6) slightly delayed
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(1318.5, now + 0.09);
    gain2.gain.setValueAtTime(0, now + 0.09);
    gain2.gain.linearRampToValueAtTime(0.2, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.09);
    osc2.stop(now + 0.56);
  } catch (err) {
    // Audio context may be restricted by autoplay policy before first gesture
    console.warn('Audio chime notice:', err);
  }
}

/**
 * Requests browser permission for desktop push notifications
 */
export async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    const permission = await Notification.requestPermission();
    return permission;
  } catch {
    return 'denied';
  }
}

/**
 * Fires a native browser system notification for incoming bank transactions
 */
export function showNativeBankNotification(parsed) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const sign = parsed.isIncome ? '+' : '-';
    const title = `${parsed.bankIcon || '⚡'} ${parsed.bankName || 'Bank Alert'}: ${sign}₹${parsed.amount.toLocaleString('en-IN')}`;
    const body = `${parsed.merchant} • Auto-categorized as ${parsed.category} (Logged to Smart Expenses)`;

    new Notification(title, {
      body: body,
      icon: '/favicon.ico',
      tag: parsed.refNumber || `bank_tx_${Date.now()}`
    });
  } catch (err) {
    console.warn('Native notification failed:', err);
  }
}

/**
 * Scans clipboard for bank SMS message
 */
export async function scanClipboardForBankSMS() {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    throw new Error('Clipboard API not supported in this browser');
  }
  const text = await navigator.clipboard.readText();
  if (!text || text.trim().length === 0) {
    return null;
  }
  const parsed = parseBankSMS(text);
  return {
    rawText: text,
    parsed: parsed
  };
}
