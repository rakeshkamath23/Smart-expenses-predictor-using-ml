/**
 * Smart Expenses - AI Receipt & Bill OCR Parser
 * Utilizes Tesseract.js WebAssembly OCR engine to extract financial line-items,
 * merchant names, dates, amounts, and category classification from physical bill photos.
 */

import { createWorker } from 'tesseract.js';
import { inferCategory, toLocalISODate, isValidISODate } from './smsParser';

// Sample bill receipts for one-click testing
export const SAMPLE_RECEIPTS = [
  {
    name: 'Starbucks Coffee Cafe Slip',
    type: 'Dining',
    merchant: 'Starbucks Coffee India',
    date: '2026-10-11',
    amount: 495.00,
    category: 'Food & Groceries',
    items: ['1x Caramel Macchiato (₹295.00)', '1x Butter Croissant (₹175.00)', 'CGST/SGST 5% (₹25.00)'],
    paymentMethod: 'VISA •••• 9286 (Smart Debit Card)',
    simulatedText: `STARBUCKS COFFEE INDIA
Store #4298 - Indiranagar, Bengaluru
GSTIN: 29AABCS1429E1Z8
----------------------------------------
Date: 11/10/2026      Time: 14:22
Order # 41289
----------------------------------------
1  CARAMEL MACCHIATO         295.00
1  BUTTER CROISSANT          175.00
SUBTOTAL                     470.00
CGST 2.5%                     11.75
SGST 2.5%                     11.75
----------------------------------------
TOTAL AMOUNT:                495.00
PAID VIA: VISA CARD ****9286
Thank you for your visit!`
  },
  {
    name: 'Nature Basket Supermarket',
    type: 'Groceries',
    merchant: 'Nature Basket Organic Store',
    date: '2026-10-10',
    amount: 1840.00,
    category: 'Food & Groceries',
    items: ['Almond Milk 1L (₹320.00)', 'Organic Rolled Oats (₹450.00)', 'Avocados 500g (₹380.00)', 'Greek Yogurt (₹290.00)', 'Artisan Sourdough (₹400.00)'],
    paymentMethod: 'UPI / Digital Wallet (GPay, PhonePe, Paytm)',
    simulatedText: `NATURE BASKET ORGANIC
Express Avenue Mall, Level 1
TAX INVOICE / CASH MEMO
Date: 10-Oct-2026
----------------------------------------
Item                    Qty    Amount
Almond Milk 1L           1     320.00
Organic Rolled Oats      1     450.00
Avocados 500g            1     380.00
Greek Yogurt             2     290.00
Artisan Sourdough        1     400.00
----------------------------------------
NET PAYABLE:                 1,840.00
MODE: UPI DIGITAL WALLET
Have a fresh day!`
  },
  {
    name: 'Apollo Pharmacy Health Bill',
    type: 'Medical',
    merchant: 'Apollo Pharmacy Ltd',
    date: '2026-10-09',
    amount: 720.00,
    category: 'Health & Medical',
    items: ['Multivitamin Pack (₹450.00)', 'Medical Mask & Sanitizer (₹270.00)'],
    paymentMethod: 'Smart Card •••• 9286',
    simulatedText: `APOLLO PHARMACY LTD
Branch #082 - Healthcare Retail
DL No: KA-B2-19284
Date: 09/10/2026
Rx Invoice: AP-94021
----------------------------------------
Multivitamin Capsules (30s)    450.00
3-Ply Surgical Mask Pack       150.00
Instant Hand Sanitizer 100ml   120.00
----------------------------------------
GRAND TOTAL:                   720.00
Cashier: Amit S.
Payment: CARD TRANS APPROVED`
  }
];

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Total keywords, most specific first. The bill's payable total wins over subtotals and over
// "cash tendered" / "change" lines, which are often larger than the bill itself.
const TOTAL_KEYWORDS = [
  /\bgrand\s+total\b/i,
  /\bnet\s+(?:payable|amount|total)\b/i,
  /\b(?:amount|balance)\s+(?:due|payable)\b/i,
  /\btotal\s+(?:amount|payable|due|inr|rs)\b/i,
  /\b(?<!sub\s?)total\b(?!\s*(?:qty|quantity|items?|savings?|discount|tax))/i,
  /\bsub\s?total\b/i
];
const NON_TOTAL_LINE = /\b(?:cash\s+tendered|tendered|change|cash\s+received|round(?:ing)?\s*off|saved|savings|discount)\b/i;
const MONEY = /(?:rs\.?|inr|₹)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

function lastMoneyOnLine(line) {
  const values = [...line.matchAll(MONEY)]
    .map((m) => parseFloat(m[1].replace(/,/g, '')))
    .filter((v) => Number.isFinite(v) && v > 0);
  return values.length ? values[values.length - 1] : 0;
}

function extractTotal(lines) {
  for (const keyword of TOTAL_KEYWORDS) {
    // Totals usually sit at the bottom: take the last matching line
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!keyword.test(line) || NON_TOTAL_LINE.test(line)) continue;
      const after = line.slice(line.search(keyword));
      const value = lastMoneyOnLine(after.replace(keyword, ''));
      if (value > 0) return value;
    }
  }
  // No total keyword: an explicit currency-marked figure, else the largest decimal price
  const currency = lines
    .filter((l) => !NON_TOTAL_LINE.test(l))
    .flatMap((l) => [...l.matchAll(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi)].map((m) => parseFloat(m[1].replace(/,/g, ''))))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (currency.length) return Math.max(...currency);
  const prices = lines
    .filter((l) => !NON_TOTAL_LINE.test(l))
    .flatMap((l) => l.match(/\b\d{1,6}\.\d{2}\b/g) || [])
    .map(Number)
    .filter((v) => v > 0 && v < 500000);
  return prices.length ? Math.max(...prices) : 0;
}

function buildDate(y, m, d) {
  const year = String(y).length === 2 ? 2000 + Number(y) : Number(y);
  const iso = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

/** Receipt date as YYYY-MM-DD (Indian day-first order), or null when none / invalid */
function extractReceiptDate(text) {
  let m = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) {
    const iso = buildDate(m[1], m[2], m[3]);
    if (iso) return iso;
  }
  m = text.match(/\b(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ,]+(\d{2,4})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const iso = buildDate(m[3], MONTHS[m[2].toLowerCase()], m[1]);
    if (iso) return iso;
  }
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) {
    const iso = buildDate(m[3], m[2], m[1]);
    if (iso) return iso;
  }
  return null;
}

/** Payment method as one of the Add Expense options (linked cards come from the Profile page) */
function detectMethod(lowerText) {
  if (/\b(?:upi|gpay|google\s*pay|phonepe|paytm|bhim)\b/.test(lowerText)) {
    return 'UPI / Digital Wallet (GPay, PhonePe, Paytm)';
  }
  if (/\b(?:card|visa|mastercard|rupay|amex)\b/.test(lowerText)) {
    try {
      const cards = JSON.parse(localStorage.getItem('smart_expenses_cards') || '[]');
      const card = Array.isArray(cards) && (cards.find((c) => c.isPrimary) || cards[0]);
      if (card) return `${card.network || 'Card'} •••• ${card.last4 || '0000'} (${card.cardType || 'Card'})`;
    } catch {
      // fall through
    }
    return 'VISA •••• 9286 (Smart Debit Card)';
  }
  if (/\bcash\b(?!\s*memo)/.test(lowerText)) return 'Cash / In-Hand';
  if (/\b(?:neft|imps|rtgs|bank\s+transfer)\b/.test(lowerText)) return 'Bank Direct Transfer (NEFT / IMPS)';
  return 'UPI / Digital Wallet (GPay, PhonePe, Paytm)';
}

/**
 * Extracts line items, amounts, merchant and metadata from raw OCR text.
 * success is false (with an error) when no payable amount is found: no amount is ever made up.
 */
export function parseReceiptText(rawText) {
  const today = toLocalISODate();
  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    return {
      success: false,
      error: 'No text could be read from this receipt.',
      amount: 0,
      merchant: 'Receipt Expense',
      category: 'Other Expenses',
      date: today,
      dateDetected: false,
      items: [],
      method: 'UPI / Digital Wallet (GPay, PhonePe, Paytm)',
      rawText: ''
    };
  }

  const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);

  // 1. Merchant name (from the top lines, ignoring invoice headers)
  const ignoredHeaderTerms = [
    'tax invoice', 'cash memo', 'receipt', 'bill', 'retail invoice',
    'welcome', 'original', 'duplicate', 'gstin', 'order', 'date', 'table'
  ];

  let merchant = 'Store Receipt';
  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const l = lines[i];
    const lower = l.toLowerCase();
    const isIgnored = ignoredHeaderTerms.some(term => lower.includes(term)) || /^[\d\s\W]+$/.test(l);
    if (!isIgnored && l.length > 3 && l.length < 40) {
      merchant = l.replace(/[#*:=_\-]/g, '').trim();
      break;
    }
  }

  // 2. Payable total
  const amount = Math.round(extractTotal(lines) * 100) / 100;

  // 3. Date (today, flagged, when the receipt has no readable date)
  const detectedDate = extractReceiptDate(rawText);

  // 4. Line items (text followed by a price), skipping totals, taxes and payment lines
  const items = [];
  for (const line of lines) {
    const itemMatch = line.match(/^([A-Za-z0-9\s._&-]{3,35})\s+(\d+(?:\.\d{2})?)$/);
    if (itemMatch) {
      const itemName = itemMatch[1].trim();
      if (!/total|tax|gst|change|tendered|cash|round/i.test(itemName)) {
        items.push(`${itemName} (₹${itemMatch[2]})`);
      }
    }
  }

  // 5. Category & method
  const category = inferCategory(`${merchant} ${rawText}`, false, merchant);
  const method = detectMethod(rawText.toLowerCase());

  return {
    success: amount > 0,
    error: amount > 0 ? '' : 'Could not find a total amount on this receipt. Enter the amount manually or try a clearer photo.',
    amount,
    merchant,
    category,
    date: detectedDate || today,
    dateDetected: Boolean(detectedDate),
    items,
    method,
    rawText
  };
}

/**
 * Runs OCR on an image file or object URL with live progress callback
 * @param {File|Blob|string} imageSource
 * @param {Function} onProgress - Callback receiving { status, progress (0-100) }
 */
export async function performReceiptOCR(imageSource, onProgress = () => {}) {
  let worker = null;
  try {
    onProgress({ status: 'Initializing Tesseract Neural Engine...', progress: 10 });
    worker = await createWorker('eng');
    onProgress({ status: 'Preprocessing receipt image & sharpening...', progress: 40 });
    const ret = await worker.recognize(imageSource);
    onProgress({ status: 'Synthesizing parsed line items...', progress: 90 });
    const parsed = parseReceiptText(ret?.data?.text || '');
    onProgress({ status: 'Completed', progress: 100 });
    return parsed;
  } catch (error) {
    console.error('Tesseract OCR error:', error);
    onProgress({ status: 'OCR failed', progress: 100 });
    // Report the failure honestly: the user enters the bill manually
    return {
      ...parseReceiptText(''),
      error: 'The receipt could not be scanned (the OCR engine failed to load or read the image). Please enter the expense manually.'
    };
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // ignore
      }
    }
  }
}
