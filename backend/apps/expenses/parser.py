"""
Python Bank SMS Parser for Smart Expenses Backend.
Parses bank SMS text (e.g. sent by an SMS-forwarder app to the webhook) and extracts the
amount, credit/debit type, merchant, category, date and payment method.
Mirrors the rules of the frontend parser (frontend/src/utils/smsParser.js).
"""
import re
from datetime import date

CATEGORY_MAP = {
    'Food': [
        'swiggy', 'zomato', 'blinkit', 'zepto', 'instamart', 'supermarket', 'groceries',
        'mcdonalds', 'kfc', 'dominos', 'pizza', 'starbucks', 'cafe', 'coffee',
        'blue tokai', 'restaurant', 'dining', 'bakery', 'subway', 'burger', 'bigbasket',
        'chai', 'eatclub', 'faasos'
    ],
    'Shopping': [
        'amazon', 'flipkart', 'myntra', 'zara', 'h&m', 'ajio', 'nike', 'adidas',
        'uniqlo', 'retail', 'clothing', 'fashion', 'mall', 'electronics', 'apple',
        'croma', 'reliance digital', 'shopping', 'store', 'meesho', 'nykaa'
    ],
    'Travel': [
        'uber', 'ola', 'rapido', 'metro', 'irctc', 'railways', 'indigo', 'air india',
        'flight', 'airline', 'fuel', 'petrol', 'diesel', 'shell', 'hpcl', 'bpcl',
        'indian oil', 'toll', 'fastag', 'transit', 'cab', 'makemytrip', 'redbus'
    ],
    'Healthcare': [
        'apollo', 'pharmeasy', '1mg', 'netmeds', 'medplus', 'pharmacy', 'hospital',
        'clinic', 'cult.fit', 'cultfit', 'gym', 'fitness', 'doctor', 'healthcare',
        'medical', 'dental', 'diagnostic'
    ],
    'Bills': [
        'bescom', 'electricity', 'power', 'water', 'gas', 'tata play', 'airtel',
        'jio', 'vi', 'vodafone', 'broadband', 'act fibernet', 'recharge', 'utility',
        'bill desk', 'billdesk', 'dth'
    ],
    'Entertainment': [
        'netflix', 'spotify', 'hotstar', 'disney', 'prime video', 'youtube', 'bookmyshow',
        'pvr', 'inox', 'cinema', 'theatre', 'steam', 'playstation', 'gaming'
    ],
    'Education': [
        'coursera', 'udemy', 'edx', 'upgrad', 'college', 'school', 'university',
        'tuition', 'fee', 'books', 'kindle', 'learning'
    ],
}

MONTHS = {
    'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
    'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12,
}

MAX_AMOUNT = 10_000_000  # ₹1 crore sanity limit
NUMBER = r'([0-9][0-9,]*(?:\.[0-9]{1,2})?)'
ACCOUNT_PREFIX = r'\b(?:a/c|ac|acct|account|card)(?:\s*(?:no\.?|number|ending(?:\s+(?:with|in))?))?\s*[:#]?\s*'
MERCHANT_STOP = r'(?=\s+on\s+(?:\d|date)|\s+(?:avl|ref|utr|bal|txn|via|using|from|for\s+(?:rs|inr))\b|[.,;](?:\s|$)|$)'
MERCHANT_PATTERNS = [
    re.compile(r'\btowards\s+(.+?)' + MERCHANT_STOP, re.IGNORECASE),
    re.compile(r'\b(?:info|vpa)[:\s-]+(.+?)' + MERCHANT_STOP, re.IGNORECASE),
    re.compile(r'\bat\s+(.+?)' + MERCHANT_STOP, re.IGNORECASE),
    re.compile(r'\bto\s+(?!your\b|a/c\b|ac\b|acct\b|account\b)(.+?)' + MERCHANT_STOP, re.IGNORECASE),
    re.compile(r'\bfrom\s+(?!your\b|a/c\b|ac\b|acct\b|account\b)(.+?)' + MERCHANT_STOP, re.IGNORECASE),
]


def _contains_word(text: str, word: str) -> bool:
    """Whole-word match ('vi' must not match 'via', 'cred' must not match 'credited')."""
    return re.search(r'(^|[^a-z0-9])' + re.escape(word.lower()) + r'($|[^a-z0-9])', text.lower()) is not None


def detect_bank_name(text: str, sender: str = '') -> str:
    combined = f"{sender} {text}"
    checks = [
        (('sbi', 'sbiinb', 'state bank'), 'State Bank of India'),
        (('icici', 'icicib'), 'ICICI Bank'),
        (('axis', 'axisbk'), 'Axis Bank'),
        (('kotak', 'kotakb'), 'Kotak Mahindra Bank'),
        (('pnb', 'pnbsms', 'punjab national'), 'Punjab National Bank'),
        (('bob', 'bobsms', 'baroda'), 'Bank of Baroda'),
        (('phonepe',), 'PhonePe UPI'),
        (('gpay', 'google pay'), 'Google Pay'),
        (('paytm',), 'Paytm'),
        (('cred', 'credpay'), 'CRED Club'),
    ]
    for words, name in checks:
        if any(_contains_word(combined, w) for w in words):
            return name
    return 'Bank Alert'


def infer_category(text: str) -> str:
    for cat, keywords in CATEGORY_MAP.items():
        if any(_contains_word(text, kw) for kw in keywords):
            return cat
    return 'Other'


def _to_float(raw: str) -> float:
    try:
        return float(raw.replace(',', ''))
    except ValueError:
        return 0.0


def extract_amount(text: str) -> float:
    for match in re.finditer(r'(?:\b(?:rs|inr)(?![a-z])\.?|₹)\s*' + NUMBER, text, re.IGNORECASE):
        before = text[max(0, match.start() - 25):match.start()].lower()
        if re.search(r'(bal(ance)?|limit|avl|available)\s*[:.-]?\s*(is\s*)?$', before):
            continue  # skip "Avl Bal Rs 38,420" style balance figures
        value = _to_float(match.group(1))
        if value > 0:
            return value
    kw = re.search(r'\b(?:debited|credited|spent|paid|withdrawn|received|deposited)\s+(?:by|with|for|of)?\s*' + NUMBER,
                   text, re.IGNORECASE)
    return _to_float(kw.group(1)) if kw else 0.0


def detect_type(lower: str):
    debit = re.search(r'\b(debited|spent|paid|withdrawn|sent|deducted|purchase[ds]?)\b', lower)
    credit = re.search(r'\b(credited|received|deposited|refunded|refund)\b', lower)
    if not debit and not credit:
        return None
    if not debit:
        return 'credit'
    if not credit:
        return 'debit'
    return 'credit' if credit.start() < debit.start() else 'debit'


def _build_date(year, month, day):
    y = int(year)
    if y < 100:
        y += 2000
    try:
        return date(y, int(month), int(day))
    except ValueError:
        return None


def extract_date(text: str):
    """Returns (date | None, matched_text | None)."""
    named = re.search(r'\b(\d{1,2})[-/\s.]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/\s.,\']*(\d{4}|\d{2})\b',
                      text, re.IGNORECASE)
    if named:
        return _build_date(named.group(3), MONTHS[named.group(2).lower()], named.group(1)), named.group(0)
    iso = re.search(r'\b(\d{4})-(\d{1,2})-(\d{1,2})\b', text)
    if iso:
        return _build_date(iso.group(1), iso.group(2), iso.group(3)), iso.group(0)
    numeric = re.search(r'\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b', text)
    if numeric:
        return _build_date(numeric.group(3), numeric.group(2), numeric.group(1)), numeric.group(0)
    return None, None


def extract_merchant(text: str) -> str:
    for pattern in MERCHANT_PATTERNS:
        match = pattern.search(text)
        if not match:
            continue
        cand = re.sub(r'^(upi|vpa|pos|bil|imps|neft)[\s*/_-]+', '', match.group(1).strip(), flags=re.IGNORECASE)
        cand = re.sub(r'\s+', ' ', re.sub(r'[_/-]+', ' ', cand)).strip()
        if len(cand) < 2 or re.fullmatch(r'(rs|inr|₹)?\s*[\d.,]+', cand, re.IGNORECASE):
            continue
        return ' '.join(w.capitalize() for w in cand.split()[:5])
    return ''


def mask_sensitive_text(text: str) -> str:
    """Keeps only the last 4 digits of account / card numbers."""
    text = re.sub('(' + ACCOUNT_PREFIX + r')[*xX.]*\s*(\d{5,})',
                  lambda m: f"{m.group(1)}XX{m.group(2)[-4:]}", text, flags=re.IGNORECASE)
    return re.sub(r'\b\d{12,19}\b', lambda m: f"XXXX{m.group(0)[-4:]}", text)


def parse_bank_message(text: str, sender: str = '') -> dict:
    if not text or not isinstance(text, str) or not text.strip():
        return {"success": False, "errors": ["Empty message"]}

    clean = re.sub(r'\s+', ' ', text.strip())
    lower = clean.lower()
    errors = []

    tx_type = detect_type(lower)
    if not tx_type:
        errors.append('Transaction type (credited/debited) not found')
    is_income = tx_type == 'credit'

    amount = extract_amount(clean)
    if amount <= 0:
        errors.append('Transaction amount not found')
    elif amount > MAX_AMOUNT:
        errors.append('Amount above the ₹1 crore limit')

    merchant = extract_merchant(clean) or ('Bank Credit' if is_income else 'Bank Debit')

    tx_date, raw_date = extract_date(clean)
    if raw_date and tx_date is None:
        errors.append(f'Invalid date "{raw_date}"')
    if tx_date is None:
        tx_date = date.today()

    if re.search(r'\bcard\b', lower):
        payment_method = 'Card'
    elif re.search(r'\bupi\b', lower) or any(w in lower for w in ('phonepe', 'gpay', 'google pay', 'paytm')):
        payment_method = 'UPI'
    elif re.search(r'\bcash\b', lower):
        payment_method = 'Cash'
    else:
        payment_method = 'Bank Transfer'

    acct = re.search(ACCOUNT_PREFIX + r'[*xX.]*\s*(\d{3,})', clean, re.IGNORECASE)
    account_ref = f"XX{acct.group(1)[-4:]}" if acct else None

    ref_match = re.search(r'\b(?:ref(?:erence)?|utr|txn(?:\s*id)?|transaction\s+id|upi\s+ref)\b\.?\s*(?:no\.?|id|number)?\s*[:#-]?\s*([A-Za-z0-9]{6,22})',
                          clean, re.IGNORECASE)
    ref_number = ref_match.group(1) if ref_match and re.search(r'\d', ref_match.group(1)) else None

    category = infer_category(merchant)
    if category == 'Other':
        category = infer_category(clean)
    if is_income:
        category = 'Other'

    return {
        "success": not errors,
        "errors": errors,
        "amount": amount,
        "is_income": is_income,
        "type": tx_type,
        "merchant": merchant,
        "category": category,
        "payment_method": payment_method,
        "date": tx_date.isoformat(),
        "ref_number": ref_number,
        "account_ref": account_ref,
        "bank_name": detect_bank_name(clean, sender),
        "raw_message": mask_sensitive_text(clean),
        "sender": sender[:40] if isinstance(sender, str) else '',
    }
