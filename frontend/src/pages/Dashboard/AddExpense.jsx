import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  saveTransaction,
  deleteTransaction,
  getStoredTransactions,
  findDuplicateTransaction,
  getBankNotificationAuditLog,
  saveBankNotificationAuditLog,
  clearBankNotificationAuditLog,
  broadcastBankNotification
} from '../../utils/transactionStore';
import {
  parseBankSMS,
  inferCategory,
  BANK_SMS_SAMPLES,
  DEMO_SMS,
  isValidISODate,
  toLocalISODate,
  MAX_TRANSACTION_AMOUNT,
  playNotificationSound,
  requestNotificationPermission,
  showNativeBankNotification,
  scanClipboardForBankSMS
} from '../../utils/smsParser';
import { calculateWalletSummary, projectBalance, formatINR } from '../../utils/walletBalance';
import { performReceiptOCR, parseReceiptText, SAMPLE_RECEIPTS } from '../../utils/receiptParser';

export default function AddExpense() {
  const navigate = useNavigate();

  // Active Collection Mode: 'sms' (Bank SMS / Alerts Auto-Sync), 'ocr' (AI Receipt OCR), 'manual' (Manual Form)
  const [collectionMode, setCollectionMode] = useState('sms');

  // Transaction Type: 'expense' or 'income'
  const [transactionType, setTransactionType] = useState('expense');

  // Form State (Manual / Editable)
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food & Groceries');
  const [paymentMethod, setPaymentMethod] = useState('VISA •••• 9286 (Smart Debit Card)');
  const [merchant, setMerchant] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState(null);

  // Status & Validation Messages
  const [statusMessage, setStatusMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  // 1. Bank SMS Parsing State (nothing is saved until the user reviews and confirms)
  const [smsInput, setSmsInput] = useState('');
  const [parsedSmsResult, setParsedSmsResult] = useState(null);
  const [smsDraft, setSmsDraft] = useState(null); // editable copy of the extracted details
  const [smsSource, setSmsSource] = useState(''); // e.g. 'Pasted SMS', 'Demo SMS (Salary credit)'
  const [smsConfirm, setSmsConfirm] = useState(null); // open confirmation step: { candidate, duplicate, balanceBefore, balanceAfter }
  const [activeSmsSubTab, setActiveSmsSubTab] = useState('paste'); // 'paste' | 'simulator' | 'clipboard'
  const [auditLog, setAuditLog] = useState(() => getBankNotificationAuditLog());

  // Notification Settings
  const [soundEnabled, setSoundEnabled] = useState(() => {
    return localStorage.getItem('smart_expenses_sound_enabled') !== 'false';
  });
  const [desktopNotifEnabled, setDesktopNotifEnabled] = useState(() => {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted';
  });

  // Clipboard Auto-Detect State
  const [clipboardAutoDetect, setClipboardAutoDetect] = useState(false);
  const lastClipboardTextRef = useRef('');

  // Purge any old HDFC demo transactions from localStorage on mount
  // (transactions the user confirmed from a Bank SMS are always kept)
  useEffect(() => {
    try {
      const savedTxs = localStorage.getItem('smart_expenses_transactions');
      if (savedTxs) {
        const txs = JSON.parse(savedTxs);
        if (Array.isArray(txs)) {
          const cleaned = txs.filter((t) => {
            if (t && t.source === 'Bank SMS') return true;
            const str = (t.name + ' ' + (t.merchant || '') + ' ' + (t.notes || '') + ' ' + (t.time || '')).toLowerCase();
            return !str.includes('hdfc');
          });
          if (cleaned.length !== txs.length) {
            localStorage.setItem('smart_expenses_transactions', JSON.stringify(cleaned));
            window.dispatchEvent(new Event('smart_expenses_transactions_updated'));
          }
        }
      }

      const savedAudit = localStorage.getItem('smart_expenses_bank_notification_audit');
      if (savedAudit) {
        const audit = JSON.parse(savedAudit);
        if (Array.isArray(audit)) {
          const cleanedAudit = audit.filter((a) => {
            if (a && a.confirmed) return true;
            const str = ((a.bankName || '') + ' ' + (a.merchant || '') + ' ' + (a.rawText || '')).toLowerCase();
            return !str.includes('hdfc');
          });
          localStorage.setItem('smart_expenses_bank_notification_audit', JSON.stringify(cleanedAudit));
          setAuditLog(cleanedAudit);
        }
      }
    } catch {}
  }, []);

  // 2. Receipt OCR Mode State
  const [ocrScanning, setOcrScanning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState({ status: '', progress: 0 });
  const [ocrResult, setOcrResult] = useState(() => parseReceiptText(SAMPLE_RECEIPTS[0].simulatedText));
  const [activeSampleReceipt, setActiveSampleReceipt] = useState(SAMPLE_RECEIPTS[0]);

  // Dynamic Payment Sources
  const [paymentMethods, setPaymentMethods] = useState([
    'UPI / Digital Wallet (GPay, PhonePe, Paytm)',
    'VISA •••• 9286 (Smart Debit Card)',
    'Mastercard •••• 4028 (Platinum Credit)',
    'Bank Direct Transfer (NEFT / IMPS)',
    'Cash / In-Hand'
  ]);

  useEffect(() => {
    try {
      const savedCards = localStorage.getItem('smart_expenses_cards');
      if (savedCards) {
        const cards = JSON.parse(savedCards);
        if (Array.isArray(cards) && cards.length > 0) {
          const cardOptions = cards.map(
            (c) => `${c.network || 'Card'} •••• ${c.last4 || '0000'} (${c.cardType || 'Card'})`
          );
          setPaymentMethods([
            'UPI / Digital Wallet (GPay, PhonePe, Paytm)',
            ...cardOptions,
            'Bank Direct Transfer (NEFT / IMPS)',
            'Cash / In-Hand'
          ]);
          setPaymentMethod(cardOptions[0] || 'UPI / Digital Wallet (GPay, PhonePe, Paytm)');
        }
      }
    } catch {}
  }, []);

  // Sync audit log on custom events
  useEffect(() => {
    const handleAuditUpdate = () => {
      setAuditLog(getBankNotificationAuditLog());
    };
    window.addEventListener('smart_expenses_bank_audit_updated', handleAuditUpdate);
    window.addEventListener('smart_expenses_transactions_updated', handleAuditUpdate);
    return () => {
      window.removeEventListener('smart_expenses_bank_audit_updated', handleAuditUpdate);
      window.removeEventListener('smart_expenses_transactions_updated', handleAuditUpdate);
    };
  }, []);

  // Window Focus Clipboard Check: loads a copied bank SMS for review (never saves it)
  useEffect(() => {
    if (!clipboardAutoDetect) return;

    const handleWindowFocus = async () => {
      try {
        const res = await scanClipboardForBankSMS();
        const text = res?.rawText?.trim();
        if (text && res.parsed?.success && text !== lastClipboardTextRef.current) {
          lastClipboardTextRef.current = text;
          loadSmsForReview(text, 'Clipboard', 'Clipboard');
        }
      } catch {}
    };

    window.addEventListener('focus', handleWindowFocus);
    return () => window.removeEventListener('focus', handleWindowFocus);
  }, [clipboardAutoDetect]);

  // Persist Notification Settings
  const toggleSound = () => {
    const nextVal = !soundEnabled;
    setSoundEnabled(nextVal);
    localStorage.setItem('smart_expenses_sound_enabled', nextVal ? 'true' : 'false');
    if (nextVal) {
      playNotificationSound();
    }
  };

  const handleEnableDesktopNotifications = async () => {
    const permission = await requestNotificationPermission();
    setDesktopNotifEnabled(permission === 'granted');
    if (permission === 'granted') {
      showNativeBankNotification({
        bankName: 'Smart Expenses',
        bankIcon: '⚡',
        amount: 0,
        merchant: 'Alerts enabled for confirmed Bank SMS transactions',
        category: 'System',
        isIncome: true
      });
    }
  };

  // =========================================================================
  // BANK SMS PARSING: Process SMS -> review & edit -> Confirm & Save
  // =========================================================================
  const draftFromParsed = (parsed) => ({
    type: parsed.isIncome ? 'credit' : 'debit',
    amount: parsed.amount ? String(parsed.amount) : '',
    merchant: parsed.merchant || '',
    date: parsed.date || toLocalISODate(new Date()),
    category: parsed.category || (parsed.isIncome ? 'Other Income' : 'Other Expenses')
  });

  const resetSmsReview = () => {
    setParsedSmsResult(null);
    setSmsDraft(null);
    setSmsConfirm(null);
    setSmsSource('');
  };

  // Parses an SMS and shows the extracted details for review. It never saves anything.
  const loadSmsForReview = (rawSms, sender = '', sourceLabel = 'Pasted SMS') => {
    setErrorMessage('');
    setStatusMessage(null);
    setSmsInput(rawSms);
    const parsed = parseBankSMS(rawSms, sender);
    if (!parsed) {
      resetSmsReview();
      setErrorMessage('Please paste a bank SMS first, or click a Demo SMS button.');
      return;
    }
    setParsedSmsResult(parsed);
    setSmsSource(sourceLabel);
    setSmsConfirm(null);
    // Offer an editable draft whenever the SMS looks like a transaction, so missing
    // details (e.g. the amount) can be filled in by hand
    setSmsDraft(parsed.type || parsed.amount ? draftFromParsed(parsed) : null);
  };

  const handleProcessSms = () => {
    if (!smsInput.trim()) {
      resetSmsReview();
      setErrorMessage('Please paste a bank SMS first, or click a Demo SMS button.');
      return;
    }
    loadSmsForReview(smsInput, '', smsSource || 'Pasted SMS');
  };

  const handleClearSms = () => {
    setSmsInput('');
    resetSmsReview();
    setErrorMessage('');
  };

  // Demo mode: fills the input with a sample SMS; the user then clicks Process SMS
  const handleDemoSms = (kind) => {
    setSmsInput(kind === 'salary' ? DEMO_SMS.salary() : DEMO_SMS.expense());
    resetSmsReview();
    setSmsSource(kind === 'salary' ? 'Demo SMS (Salary credit)' : 'Demo SMS (Expense debit)');
    setErrorMessage('');
    setStatusMessage(null);
  };

  // Typing in the SMS box makes any earlier preview stale
  const handleSmsChange = (text) => {
    setSmsInput(text);
    if (parsedSmsResult || smsDraft) {
      resetSmsReview();
    }
  };

  const updateSmsDraft = (field, value) => {
    setSmsConfirm(null);
    setSmsDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, [field]: value };
      if (field === 'type' && value !== prev.type) {
        // Switching credit/debit switches the category list, so re-infer the category
        next.category = inferCategory(parsedSmsResult?.rawText || '', value === 'credit', next.merchant);
      }
      return next;
    });
  };

  const validateSmsDraft = (draft) => {
    const problems = [];
    if (draft.type !== 'credit' && draft.type !== 'debit') {
      problems.push('Choose whether this is a credit or a debit.');
    }
    const amountText = String(draft.amount).trim();
    const value = Number(amountText);
    if (!amountText || !Number.isFinite(value) || value <= 0) {
      problems.push('Enter an amount greater than ₹0.');
    } else if (!/^\d+(\.\d{1,2})?$/.test(amountText)) {
      problems.push('The amount can have at most 2 decimal places.');
    } else if (value > MAX_TRANSACTION_AMOUNT) {
      problems.push('The amount is above the ₹1 crore limit for a single transaction.');
    }
    if (!draft.merchant.trim()) {
      problems.push('Enter a description or merchant name.');
    } else if (draft.merchant.trim().length > 60) {
      problems.push('Keep the description under 60 characters.');
    }
    if (!isValidISODate(draft.date)) {
      problems.push('Enter a valid transaction date.');
    } else if (draft.date > toLocalISODate(new Date())) {
      problems.push('The transaction date cannot be in the future.');
    } else if (draft.date < '2000-01-01') {
      problems.push('The transaction date looks incorrect (before the year 2000).');
    }
    if (!draft.category) {
      problems.push('Choose a category.');
    }
    return problems;
  };

  const buildSmsTransaction = (draft) => {
    const isIncome = draft.type === 'credit';
    const value = Math.round(Number(draft.amount) * 100) / 100;
    const categoryList = isIncome ? incomeCategories : expenseCategories;
    const accountRef = parsedSmsResult?.accountRef || null;
    const refNumber = parsedSmsResult?.refNumber || null;
    return {
      id: Date.now(),
      date: draft.date,
      time: 'Bank SMS',
      name: draft.merchant.trim(),
      merchant: draft.merchant.trim(),
      category: draft.category,
      amount: isIncome ? value : -value,
      method: parsedSmsResult?.method || 'Bank Direct Transfer (NEFT / IMPS)',
      icon: categoryList.find((c) => c.label === draft.category)?.icon || (isIncome ? '💰' : '💳'),
      isIncome,
      type: isIncome ? 'credit' : 'debit',
      source: 'Bank SMS',
      accountRef,
      refNumber,
      bankName: parsedSmsResult?.bankName || 'Bank SMS',
      smsFingerprint: parsedSmsResult?.fingerprint || null,
      notes: `From bank SMS${accountRef ? ` (A/c ${accountRef})` : ''}${refNumber ? ` • Ref ${refNumber}` : ''}`,
      receiptFileName: null
    };
  };

  const duplicateMessage = (match) =>
    `Duplicate blocked: this SMS has already been saved ("${match.merchant || match.name}", ₹${formatINR(match.amount)} on ${match.date}). It was not saved again.`;

  // Step 1 of saving: validate and open the confirmation step
  const handleRequestSmsSave = () => {
    setErrorMessage('');
    if (!smsDraft) return;
    const problems = validateSmsDraft(smsDraft);
    if (problems.length > 0) {
      setErrorMessage(problems.join(' '));
      return;
    }
    const candidate = buildSmsTransaction(smsDraft);
    const transactions = getStoredTransactions();
    const duplicate = findDuplicateTransaction(candidate, transactions);
    if (duplicate?.kind === 'exact') {
      setErrorMessage(duplicateMessage(duplicate.match));
      return;
    }
    const balanceBefore = calculateWalletSummary(transactions).balance;
    setSmsConfirm({
      candidate,
      duplicate,
      balanceBefore,
      balanceAfter: projectBalance(balanceBefore, candidate.amount, candidate.isIncome)
    });
  };

  // Step 2 of saving: the user confirmed, so persist the transaction
  const handleConfirmSmsSave = () => {
    if (!smsConfirm) return;
    const tx = { ...smsConfirm.candidate, id: Date.now(), createdAt: new Date().toISOString() };

    // Re-check right before writing (guards against double clicks and other open tabs)
    const duplicate = findDuplicateTransaction(tx);
    if (duplicate?.kind === 'exact') {
      setSmsConfirm(null);
      setErrorMessage(duplicateMessage(duplicate.match));
      return;
    }

    saveTransaction(tx);

    const historyEntry = {
      txId: tx.id,
      confirmed: true,
      source: smsSource || 'Pasted SMS',
      merchant: tx.merchant,
      amount: Math.abs(tx.amount),
      isIncome: tx.isIncome,
      category: tx.category,
      date: tx.date,
      method: tx.method,
      accountRef: tx.accountRef,
      bankName: tx.bankName,
      bankIcon: parsedSmsResult?.bankIcon || (tx.isIncome ? '💰' : '🏦'),
      rawText: parsedSmsResult?.rawText || '', // account numbers already masked by the parser
      timestamp: tx.createdAt
    };
    saveBankNotificationAuditLog(historyEntry);
    setAuditLog(getBankNotificationAuditLog());
    broadcastBankNotification(historyEntry, 'Bank SMS (confirmed by you)');
    if (desktopNotifEnabled) {
      showNativeBankNotification(historyEntry);
    }

    setStatusMessage({
      type: tx.isIncome ? 'income' : 'expense',
      amount: formatINR(tx.amount),
      category: tx.category,
      merchant: tx.merchant,
      method: tx.method,
      source: 'Bank SMS',
      txId: tx.id,
      balanceAfter: calculateWalletSummary(getStoredTransactions()).balance
    });

    setSmsInput('');
    resetSmsReview();
  };

  // Revert / Undo a saved transaction (also removes it from the Bank SMS history)
  const handleUndoTransaction = (txId) => {
    if (txId) {
      deleteTransaction(txId);
      setStatusMessage(null);
      setAuditLog(getBankNotificationAuditLog());
    }
  };

  // Field styles for the editable SMS preview (match the manual entry form)
  const smsLabelStyle = { display: 'block', fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700, marginBottom: '0.35rem' };
  const smsFieldStyle = {
    width: '100%',
    padding: '0.65rem 0.85rem',
    borderRadius: '12px',
    background: 'rgba(7, 21, 46, 0.75)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    color: '#ffffff',
    fontSize: '0.95rem',
    outline: 'none',
    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)',
    boxSizing: 'border-box'
  };

  // Read the clipboard once and load any SMS for review
  const handleScanClipboard = async () => {
    try {
      const res = await scanClipboardForBankSMS();
      if (res && res.rawText && res.rawText.trim()) {
        lastClipboardTextRef.current = res.rawText.trim();
        loadSmsForReview(res.rawText.trim(), 'Clipboard', 'Clipboard');
      } else {
        setErrorMessage('Clipboard is empty or contains non-text content.');
      }
    } catch {
      setErrorMessage('Browser clipboard permission not granted. Please allow clipboard access or paste the SMS into the Paste Bank SMS box.');
    }
  };

  // Handle OCR upload
  const handleOcrFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setErrorMessage('Receipt image must be under 8MB');
      return;
    }

    setReceiptFile(file);
    const reader = new FileReader();
    reader.onload = async () => {
      setReceiptPreview(reader.result);
      setOcrScanning(true);
      setOcrProgress({ status: 'Starting Neural Vision Scanner...', progress: 15 });

      try {
        setErrorMessage('');
        const res = await performReceiptOCR(reader.result, (prog) => {
          setOcrProgress(prog);
        });
        setOcrResult(res);
        if (!res.success) setErrorMessage(res.error || 'Could not extract a valid amount from the receipt.');
      } catch (err) {
        console.error('OCR failed', err);
      } finally {
        setOcrScanning(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const loadSampleReceipt = (receipt) => {
    setActiveSampleReceipt(receipt);
    setReceiptFile(null);
    setReceiptPreview(null);
    setOcrProgress({ status: 'Simulating instant scan...', progress: 100 });
    const res = parseReceiptText(receipt.simulatedText);
    setOcrResult(res);
  };

  // Commit Parsed OCR Receipt Transaction to Store
  const handleSaveOcrTransaction = () => {
    if (!ocrResult || !ocrResult.success) {
      setErrorMessage('Could not extract a valid amount from the receipt.');
      return;
    }

    const signedAmount = -Math.abs(ocrResult.amount);
    const itemsSummary = ocrResult.items && ocrResult.items.length > 0 ? ocrResult.items.slice(0, 3).join(', ') : '';

    const newTx = {
      id: Date.now(),
      date: ocrResult.date,
      time: 'Auto-Collected (AI Receipt OCR)',
      name: ocrResult.merchant,
      merchant: ocrResult.merchant,
      category: ocrResult.category,
      amount: signedAmount,
      method: ocrResult.method,
      icon: '📸',
      isIncome: false,
      notes: `Scanned Receipt${itemsSummary ? `: ${itemsSummary}` : ''}`,
      receiptFileName: receiptFile ? receiptFile.name : `${ocrResult.merchant}_Receipt.png`,
    };

    saveTransaction(newTx);

    setStatusMessage({
      type: 'expense',
      amount: ocrResult.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 }),
      category: ocrResult.category,
      merchant: ocrResult.merchant,
      method: ocrResult.method,
      source: 'AI Receipt OCR Scanner'
    });
  };

  // Transfer Parsed Data into Manual Form for Editing
  const transferToManualForm = (data, isFromSms = true) => {
    setTransactionType(data.isIncome ? 'income' : 'expense');
    setAmount(Number(data.amount) > 0 ? String(data.amount) : '');
    setCategory(data.category);
    setMerchant(data.merchant);
    setDate(data.date);
    setPaymentMethod(data.method);
    setNotes(isFromSms ? `SMS: ${String(data.rawText || '').slice(0, 100)}...` : `Receipt scanned: ${data.merchant}`);
    setCollectionMode('manual');
  };

  // Expense Categories
  const expenseCategories = [
    { label: 'Food & Groceries', icon: '🛒', color: '#38bdf8' },
    { label: 'Shopping & Apparel', icon: '🛍', color: '#818cf8' },
    { label: 'Transport & Commute', icon: '🚗', color: '#34d399' },
    { label: 'Health & Medical', icon: '💖', color: '#f43f5e' },
    { label: 'Bills & Utilities', icon: '💡', color: '#60a5fa' },
    { label: 'Entertainment & Leisure', icon: '🎬', color: '#fbbf24' },
    { label: 'Education & Courses', icon: '📚', color: '#a78bfa' },
    { label: 'Other Expenses', icon: '📦', color: '#94a3b8' },
  ];

  // Income Categories
  const incomeCategories = [
    { label: 'Salary / Payroll', icon: '💼', color: '#34d399' },
    { label: 'Freelance & Consulting', icon: '💻', color: '#38bdf8' },
    { label: 'Business & Sales', icon: '🏬', color: '#fbbf24' },
    { label: 'Investments & Returns', icon: '📈', color: '#818cf8' },
    { label: 'Rental & Real Estate', icon: '🏡', color: '#60a5fa' },
    { label: 'Gifts & Grants', icon: '🎁', color: '#f43f5e' },
    { label: 'Other Income', icon: '💵', color: '#10b981' },
  ];

  const currentCategories = transactionType === 'expense' ? expenseCategories : incomeCategories;

  // Handle Manual Form Submission
  const handleManualSubmit = (e) => {
    e.preventDefault();
    setErrorMessage('');

    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a valid amount greater than ₹0.00');
      return;
    }

    if (!category) {
      setErrorMessage('Please select a category for this transaction');
      return;
    }

    const isIncome = transactionType === 'income';
    const signedAmount = isIncome ? Math.abs(parsedAmount) : -Math.abs(parsedAmount);

    const activeCatObj = currentCategories.find((c) => c.label === category);
    const categoryIcon = activeCatObj?.icon || (isIncome ? '💰' : '💳');

    const newTransaction = {
      id: Date.now(),
      date: date || new Date().toISOString().split('T')[0],
      time: 'Manual Entry',
      name: merchant.trim() || category,
      merchant: merchant.trim() || category,
      category: category,
      amount: signedAmount,
      method: paymentMethod,
      icon: categoryIcon,
      isIncome: isIncome,
      notes: notes.trim(),
      receiptFileName: receiptFile ? receiptFile.name : null,
    };

    saveTransaction(newTransaction);

    setStatusMessage({
      type: transactionType,
      amount: parsedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 }),
      category: category,
      merchant: merchant.trim() || category,
      method: paymentMethod,
      source: 'Manual Form'
    });

    setAmount('');
    setMerchant('');
    setNotes('');
    setReceiptFile(null);
    setReceiptPreview(null);
  };

  return (
    <div style={{ color: '#ffffff', maxWidth: '880px', margin: '0 auto', width: '100%', minWidth: 0 }}>
      {/* Mode Selector Navigation Tabs */}
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        marginBottom: '1.5rem',
        width: '100%'
      }}>
        <div className="add-expense-tabs" role="tablist" aria-label="Transaction Entry Mode">
          <button
            type="button"
            role="tab"
            aria-selected={collectionMode === 'sms'}
            onClick={() => { setCollectionMode('sms'); setErrorMessage(''); }}
            className={`add-expense-tab-btn ${collectionMode === 'sms' ? 'active-sms' : ''}`}
          >
            <span>⚡</span>
            <span>Bank SMS</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={collectionMode === 'ocr'}
            onClick={() => { setCollectionMode('ocr'); setErrorMessage(''); }}
            className={`add-expense-tab-btn ${collectionMode === 'ocr' ? 'active-ocr' : ''}`}
          >
            <span>📸</span>
            <span>AI Receipt OCR</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={collectionMode === 'manual'}
            onClick={() => { setCollectionMode('manual'); setErrorMessage(''); }}
            className={`add-expense-tab-btn ${collectionMode === 'manual' ? 'active-manual' : ''}`}
          >
            <span>✍️</span>
            <span>Manual Entry</span>
          </button>
        </div>
      </div>

      {/* Success Notification Banner with Quick Undo */}
      {statusMessage && (
        <div style={{
          padding: '1.1rem 1.4rem',
          borderRadius: '18px',
          backgroundColor: statusMessage.type === 'income' ? 'rgba(16, 185, 129, 0.18)' : 'rgba(37, 99, 235, 0.2)',
          border: `1px solid ${statusMessage.type === 'income' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(56, 189, 248, 0.4)'}`,
          marginBottom: '1.5rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
          animation: 'fadeIn 0.3s ease',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.3)'
        }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: statusMessage.type === 'income' ? '#6ee7b7' : '#7dd3fc', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span>✅</span>
              <span>{statusMessage.type === 'income' ? 'Income' : 'Expense'} of ₹{statusMessage.amount} Logged Successfully!</span>
            </div>
            <div style={{ fontSize: '0.84rem', color: '#cbd5e1', marginTop: '0.25rem' }}>
              Merchant: <strong>{statusMessage.merchant}</strong> • Category: <strong>{statusMessage.category}</strong> • Method: <strong>{statusMessage.method}</strong> • Source: <span style={{ color: '#fcd34d' }}>{statusMessage.source}</span>
            </div>
            {statusMessage.balanceAfter !== undefined && (
              <div style={{ fontSize: '0.84rem', color: '#e2e8f0', marginTop: '0.25rem' }}>
                Wallet balance is now <strong>{statusMessage.balanceAfter < 0 ? '-' : ''}₹{formatINR(statusMessage.balanceAfter)}</strong>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
            {statusMessage.txId && (
              <button
                type="button"
                onClick={() => handleUndoTransaction(statusMessage.txId)}
                style={{
                  fontSize: '0.82rem',
                  padding: '0.45rem 0.85rem',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(244, 63, 94, 0.2)',
                  color: '#fca5a5',
                  fontWeight: 700,
                  border: '1px solid rgba(244, 63, 94, 0.4)',
                  cursor: 'pointer'
                }}
              >
                ↩ Undo
              </button>
            )}

            {statusMessage.balanceAfter !== undefined && (
              <Link
                to="/dashboard"
                style={{
                  fontSize: '0.85rem',
                  padding: '0.45rem 1rem',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(255, 255, 255, 0.12)',
                  color: '#ffffff',
                  fontWeight: 700,
                  textDecoration: 'none',
                  border: '1px solid rgba(255, 255, 255, 0.25)'
                }}
              >
                Wallet & Overview &rarr;
              </Link>
            )}

            <Link
              to="/dashboard/history"
              style={{
                fontSize: '0.85rem',
                padding: '0.45rem 1rem',
                borderRadius: '10px',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontWeight: 700,
                textDecoration: 'none'
              }}
            >
              View in Ledger &rarr;
            </Link>
          </div>
        </div>
      )}

      {/* Error Message */}
      {errorMessage && (
        <div style={{
          padding: '0.85rem 1.2rem',
          borderRadius: '14px',
          backgroundColor: 'rgba(244, 63, 94, 0.18)',
          border: '1px solid rgba(244, 63, 94, 0.4)',
          color: '#fca5a5',
          fontSize: '0.88rem',
          fontWeight: 600,
          marginBottom: '1.5rem'
        }}>
          ⚠️ {errorMessage}
        </div>
      )}

      {/* Main Glassmorphic Container */}
      <div className="add-expense-card">

        {/* ============================================================== */}
        {/* MODE 1: BANK SMS PARSING (paste / demo SMS -> review -> confirm) */}
        {/* ============================================================== */}
        {collectionMode === 'sms' && (
          <div>
            {/* 1. Bank SMS Parser Header & Controls */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(8, 28, 65, 0.85) 0%, rgba(13, 37, 85, 0.75) 100%)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: '20px',
              padding: '1.25rem 1.5rem',
              marginBottom: '1.75rem',
              boxShadow: '0 12px 30px rgba(0, 0, 0, 0.35)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div style={{
                    width: '12px',
                    height: '12px',
                    borderRadius: '50%',
                    background: '#10b981',
                    boxShadow: '0 0 10px #10b981',
                    animation: 'pulse 1.8s infinite'
                  }} />
                  <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.01em' }}>
                    Bank SMS Parser
                  </span>
                  <span style={{
                    fontSize: '0.72rem',
                    padding: '0.2rem 0.6rem',
                    borderRadius: '9999px',
                    background: 'rgba(56, 189, 248, 0.18)',
                    color: '#7dd3fc',
                    border: '1px solid rgba(56, 189, 248, 0.3)',
                    fontWeight: 700
                  }}>
                    You confirm every save
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {/* Sound Chime Toggle */}
                  <button
                    type="button"
                    onClick={toggleSound}
                    style={{
                      background: soundEnabled ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                      border: `1px solid ${soundEnabled ? 'rgba(56, 189, 248, 0.4)' : 'rgba(255, 255, 255, 0.15)'}`,
                      borderRadius: '10px',
                      padding: '0.35rem 0.65rem',
                      color: soundEnabled ? '#7dd3fc' : '#94a3b8',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                    title="Audio chime plays when a confirmed transaction is saved"
                  >
                    <span>{soundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF'}</span>
                  </button>

                  {/* Desktop Push Alert */}
                  {!desktopNotifEnabled ? (
                    <button
                      type="button"
                      onClick={handleEnableDesktopNotifications}
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        borderRadius: '10px',
                        padding: '0.35rem 0.7rem',
                        color: '#fcd34d',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      🔔 Enable OS Alerts
                    </button>
                  ) : (
                    <span style={{ fontSize: '0.74rem', color: '#86efac', fontWeight: 600 }}>
                      🔔 OS Push: Active
                    </span>
                  )}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '0.84rem', color: '#93c5fd', lineHeight: 1.5 }}>
                Paste a bank transaction SMS (or use a Demo SMS). The parser extracts the credit/debit type, amount,
                description, date and a masked account reference, and shows them for you to check and edit. Nothing is saved
                until you confirm. This app does not read SMS from your phone and is not connected to any bank.
              </p>
            </div>

            {/* 2. SMS Input Options (Sub-Tabs) */}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{
                display: 'flex',
                background: 'rgba(7, 21, 46, 0.65)',
                padding: '0.3rem',
                borderRadius: '14px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                gap: '0.35rem',
                flexWrap: 'wrap'
              }}>
                {[
                  { key: 'paste', icon: '✍️', label: 'Paste Bank SMS' },
                  { key: 'simulator', icon: '⚡', label: 'Sample Bank SMS' },
                  { key: 'clipboard', icon: '📋', label: 'Clipboard' }
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveSmsSubTab(tab.key)}
                    style={{
                      flex: 1,
                      minWidth: '130px',
                      padding: '0.55rem 0.85rem',
                      borderRadius: '10px',
                      background: activeSmsSubTab === tab.key ? 'rgba(37, 99, 235, 0.4)' : 'transparent',
                      border: activeSmsSubTab === tab.key ? '1px solid rgba(56, 189, 248, 0.5)' : '1px solid transparent',
                      color: activeSmsSubTab === tab.key ? '#ffffff' : '#94a3b8',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <span>{tab.icon}</span>
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* SUB-TAB 1: Paste Bank SMS (main parsing interface) */}
            {activeSmsSubTab === 'paste' && (
              <div style={{ marginBottom: '1.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <label htmlFor="bank-sms-input" style={{ fontSize: '0.92rem', fontWeight: 700, color: '#e2e8f0' }}>
                    Paste a Bank Transaction SMS:
                  </label>
                  <span style={{ fontSize: '0.78rem', color: '#93c5fd' }}>
                    Works with typical Indian bank credit / debit SMS formats
                  </span>
                </div>
                <textarea
                  id="bank-sms-input"
                  rows={3}
                  value={smsInput}
                  onChange={(e) => handleSmsChange(e.target.value)}
                  placeholder="e.g. Dear Customer, Your A/C XX1234 has been credited with INR 40000.00 towards SALARY on 01-Dec-2026."
                  style={{
                    width: '100%',
                    padding: '1rem',
                    borderRadius: '16px',
                    background: 'rgba(7, 21, 46, 0.75)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#ffffff',
                    fontSize: '0.95rem',
                    fontFamily: 'inherit',
                    outline: 'none',
                    resize: 'vertical',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)',
                    marginBottom: '0.8rem'
                  }}
                />

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleProcessSms}
                    style={{
                      flex: '2 1 200px',
                      padding: '0.85rem',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                      color: '#ffffff',
                      fontSize: '0.92rem',
                      fontWeight: 700,
                      border: '1px solid rgba(255, 255, 255, 0.25)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem'
                    }}
                  >
                    <span>⚡ Process SMS</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearSms}
                    style={{
                      flex: '1 1 100px',
                      padding: '0.85rem',
                      borderRadius: '12px',
                      background: 'rgba(255, 255, 255, 0.09)',
                      color: '#e2e8f0',
                      fontSize: '0.88rem',
                      fontWeight: 600,
                      border: '1px solid rgba(255,255,255,0.18)',
                      cursor: 'pointer'
                    }}
                  >
                    ✕ Clear
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoSms('salary')}
                    title="Fill the box with a sample salary credit SMS"
                    style={{
                      flex: '1 1 150px',
                      padding: '0.85rem',
                      borderRadius: '12px',
                      background: 'rgba(16, 185, 129, 0.15)',
                      color: '#6ee7b7',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      border: '1px solid rgba(16, 185, 129, 0.35)',
                      cursor: 'pointer'
                    }}
                  >
                    💼 Demo SMS (Salary)
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoSms('expense')}
                    title="Fill the box with a sample expense debit SMS"
                    style={{
                      flex: '1 1 150px',
                      padding: '0.85rem',
                      borderRadius: '12px',
                      background: 'rgba(244, 63, 94, 0.12)',
                      color: '#fca5a5',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      border: '1px solid rgba(244, 63, 94, 0.35)',
                      cursor: 'pointer'
                    }}
                  >
                    🛍 Demo SMS (Expense)
                  </button>
                </div>
              </div>
            )}

            {/* SUB-TAB 2: Sample Bank SMS (loads for review, never auto-saves) */}
            {activeSmsSubTab === 'simulator' && (
              <div style={{ marginBottom: '1.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#e2e8f0', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Tap a Sample SMS to Load It for Review:
                  </div>
                  <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                    Nothing is saved until you confirm
                  </span>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.65rem'
                }}>
                  {BANK_SMS_SAMPLES.map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => loadSmsForReview(sample.sms, sample.sender, `Sample SMS (${sample.bank})`)}
                      style={{
                        background: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        borderRadius: '14px',
                        padding: '0.85rem 1rem',
                        color: '#f8fafc',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(56, 189, 248, 0.18)';
                        e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.45)';
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)';
                        e.currentTarget.style.transform = 'translateY(0)';
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#93c5fd' }}>
                          {sample.bank}
                        </span>
                        <span style={{ fontSize: '1rem' }}>{sample.icon}</span>
                      </div>

                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {sample.merchant}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.2rem' }}>
                        <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                          {sample.category}
                        </span>
                        <span style={{
                          fontSize: '0.98rem',
                          fontWeight: 800,
                          color: sample.sms.toLowerCase().includes('credited') ? '#34d399' : '#f43f5e'
                        }}>
                          {sample.sms.toLowerCase().includes('credited') ? '+' : '-'}₹{sample.amount.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* SUB-TAB 3: Clipboard (loads for review, never auto-saves) */}
            {activeSmsSubTab === 'clipboard' && (
              <div style={{
                background: 'rgba(8, 22, 48, 0.8)',
                borderRadius: '18px',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                padding: '1.5rem',
                marginBottom: '1.75rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.8rem' }}>
                  <span style={{ fontSize: '1.4rem' }}>📋</span>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>
                      Load a Bank SMS from the Clipboard
                    </h3>
                    <div style={{ fontSize: '0.8rem', color: '#93c5fd' }}>
                      Copy a bank SMS, then load it here. The details are extracted for your review; nothing is saved until you confirm
                    </div>
                  </div>
                </div>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'rgba(255, 255, 255, 0.04)',
                  padding: '0.9rem 1.1rem',
                  borderRadius: '14px',
                  marginBottom: '1.25rem',
                  flexWrap: 'wrap',
                  gap: '0.8rem'
                }}>
                  <div>
                    <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#f8fafc' }}>
                      Check Clipboard When You Return to This Tab
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                      When you switch back to this tab, a copied bank SMS is loaded for review (not saved)
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setClipboardAutoDetect(!clipboardAutoDetect)}
                    style={{
                      background: clipboardAutoDetect ? 'rgba(16, 185, 129, 0.25)' : 'rgba(255, 255, 255, 0.08)',
                      border: `1px solid ${clipboardAutoDetect ? 'rgba(16, 185, 129, 0.5)' : 'rgba(255, 255, 255, 0.2)'}`,
                      borderRadius: '10px',
                      padding: '0.45rem 1rem',
                      color: clipboardAutoDetect ? '#6ee7b7' : '#cbd5e1',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {clipboardAutoDetect ? '🟢 Check on Return: ON' : '⚪ Check on Return: OFF'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleScanClipboard}
                  style={{
                    width: '100%',
                    padding: '0.85rem',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#ffffff',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    border: '1px solid rgba(255, 255, 255, 0.25)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 6px 20px rgba(37, 99, 235, 0.35)'
                  }}
                >
                  <span>📋 Load SMS from Clipboard Now</span>
                </button>
              </div>
            )}

            {/* 3. Extracted Details Preview: review, edit, then confirm */}
            {parsedSmsResult && (
              <div style={{
                background: smsDraft ? 'rgba(8, 22, 48, 0.85)' : 'rgba(30, 20, 30, 0.6)',
                borderRadius: '20px',
                border: `1px solid ${smsDraft ? 'rgba(56, 189, 248, 0.35)' : 'rgba(244, 63, 94, 0.4)'}`,
                padding: '1.5rem',
                marginBottom: '1.75rem',
                position: 'relative',
                boxShadow: '0 12px 35px rgba(0,0,0,0.35)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span style={{ fontSize: '1.3rem' }}>{parsedSmsResult.bankIcon || '🏦'}</span>
                    <div>
                      <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>
                        Extracted Transaction Details
                      </h3>
                      <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                        {parsedSmsResult.bankName} • Source: {smsSource || 'Pasted SMS'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    {smsDraft && (
                      <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        padding: '0.25rem 0.7rem',
                        borderRadius: '9999px',
                        background: 'rgba(251, 191, 36, 0.18)',
                        color: '#fcd34d',
                        border: '1px solid rgba(251, 191, 36, 0.35)'
                      }}>
                        Not saved yet: review below
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={resetSmsReview}
                      style={{
                        background: 'rgba(255, 255, 255, 0.1)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        borderRadius: '8px',
                        color: '#cbd5e1',
                        padding: '0.25rem 0.65rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                      title="Discard these extracted details"
                    >
                      ✕ Dismiss
                    </button>
                  </div>
                </div>

                {/* Problems found while reading the SMS */}
                {parsedSmsResult.errors.length > 0 && (
                  <div style={{
                    background: 'rgba(244, 63, 94, 0.12)',
                    border: '1px solid rgba(244, 63, 94, 0.35)',
                    borderRadius: '12px',
                    padding: '0.75rem 1rem',
                    marginBottom: '1rem',
                    color: '#fca5a5',
                    fontSize: '0.85rem'
                  }}>
                    <div style={{ fontWeight: 800, marginBottom: '0.3rem' }}>
                      {smsDraft ? '⚠️ Please correct these details before saving:' : '⚠️ This does not look like a bank transaction SMS:'}
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '1.2rem', lineHeight: 1.5 }}>
                      {parsedSmsResult.errors.map((err) => <li key={err}>{err}</li>)}
                    </ul>
                  </div>
                )}

                {parsedSmsResult.warnings.length > 0 && smsDraft && (
                  <div style={{
                    background: 'rgba(251, 191, 36, 0.1)',
                    border: '1px solid rgba(251, 191, 36, 0.3)',
                    borderRadius: '12px',
                    padding: '0.75rem 1rem',
                    marginBottom: '1rem',
                    color: '#fde68a',
                    fontSize: '0.85rem'
                  }}>
                    <ul style={{ margin: 0, paddingLeft: '1.2rem', lineHeight: 1.5 }}>
                      {parsedSmsResult.warnings.map((w) => <li key={w}>{w}</li>)}
                    </ul>
                  </div>
                )}

                {smsDraft ? (
                  <div>
                    {/* Credit / Debit */}
                    <div style={{ marginBottom: '1rem' }}>
                      <div style={smsLabelStyle}>Transaction Type</div>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {[
                          { key: 'credit', label: '＋ Credit (money in)', on: 'rgba(16, 185, 129, 0.25)', border: 'rgba(16, 185, 129, 0.6)', color: '#6ee7b7' },
                          { key: 'debit', label: '－ Debit (money out)', on: 'rgba(244, 63, 94, 0.22)', border: 'rgba(244, 63, 94, 0.6)', color: '#fca5a5' }
                        ].map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => updateSmsDraft('type', opt.key)}
                            aria-pressed={smsDraft.type === opt.key}
                            style={{
                              flex: '1 1 160px',
                              padding: '0.6rem 0.9rem',
                              borderRadius: '10px',
                              background: smsDraft.type === opt.key ? opt.on : 'rgba(255, 255, 255, 0.05)',
                              border: `1px solid ${smsDraft.type === opt.key ? opt.border : 'rgba(255, 255, 255, 0.15)'}`,
                              color: smsDraft.type === opt.key ? opt.color : '#94a3b8',
                              fontSize: '0.88rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '1rem',
                      marginBottom: '1.2rem'
                    }}>
                      <div>
                        <label htmlFor="sms-amount" style={smsLabelStyle}>Amount (₹)</label>
                        <input
                          id="sms-amount"
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={smsDraft.amount}
                          onChange={(e) => updateSmsDraft('amount', e.target.value)}
                          style={{ ...smsFieldStyle, fontSize: '1.1rem', fontWeight: 800, color: smsDraft.type === 'credit' ? '#34d399' : '#f87171' }}
                        />
                      </div>

                      <div>
                        <label htmlFor="sms-merchant" style={smsLabelStyle}>Description / Merchant</label>
                        <input
                          id="sms-merchant"
                          type="text"
                          maxLength={60}
                          value={smsDraft.merchant}
                          onChange={(e) => updateSmsDraft('merchant', e.target.value)}
                          style={smsFieldStyle}
                        />
                      </div>

                      <div>
                        <label htmlFor="sms-date" style={smsLabelStyle}>Transaction Date</label>
                        <input
                          id="sms-date"
                          type="date"
                          max={toLocalISODate(new Date())}
                          value={smsDraft.date}
                          onChange={(e) => updateSmsDraft('date', e.target.value)}
                          style={smsFieldStyle}
                        />
                      </div>

                      <div>
                        <label htmlFor="sms-category" style={smsLabelStyle}>Category</label>
                        <select
                          id="sms-category"
                          value={smsDraft.category}
                          onChange={(e) => updateSmsDraft('category', e.target.value)}
                          style={smsFieldStyle}
                        >
                          {(smsDraft.type === 'credit' ? incomeCategories : expenseCategories).map((c) => (
                            <option key={c.label} value={c.label} style={{ color: '#0f172a' }}>
                              {c.icon} {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div style={smsLabelStyle}>Account Reference</div>
                        <div style={{ ...smsFieldStyle, color: '#cbd5e1', background: 'rgba(255, 255, 255, 0.04)' }}>
                          {parsedSmsResult.accountRef ? `A/c ${parsedSmsResult.accountRef} (masked)` : 'Not found in SMS'}
                        </div>
                      </div>

                      <div>
                        <div style={smsLabelStyle}>Payment Method</div>
                        <div style={{ ...smsFieldStyle, color: '#cbd5e1', background: 'rgba(255, 255, 255, 0.04)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {parsedSmsResult.method}
                          {parsedSmsResult.refNumber ? ` • Ref ${parsedSmsResult.refNumber}` : ''}
                        </div>
                      </div>
                    </div>

                    {!smsConfirm ? (
                      <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={handleRequestSmsSave}
                          style={{
                            flex: 1,
                            minWidth: '220px',
                            padding: '0.85rem 1.6rem',
                            borderRadius: '12px',
                            background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                            color: '#ffffff',
                            fontSize: '0.95rem',
                            fontWeight: 700,
                            border: '1px solid rgba(255,255,255,0.25)',
                            boxShadow: '0 6px 20px rgba(37, 99, 235, 0.4)',
                            cursor: 'pointer'
                          }}
                        >
                          ✓ Confirm & Save
                        </button>

                        <button
                          type="button"
                          onClick={handleClearSms}
                          style={{
                            padding: '0.85rem 1.4rem',
                            borderRadius: '12px',
                            background: 'rgba(244, 63, 94, 0.15)',
                            color: '#fca5a5',
                            fontSize: '0.88rem',
                            fontWeight: 600,
                            border: '1px solid rgba(244, 63, 94, 0.35)',
                            cursor: 'pointer'
                          }}
                        >
                          ✕ Clear
                        </button>
                      </div>
                    ) : (
                      /* Confirmation step */
                      <div
                        role="alertdialog"
                        aria-label="Confirm saving this transaction"
                        style={{
                          background: 'rgba(37, 99, 235, 0.14)',
                          border: '1px solid rgba(56, 189, 248, 0.45)',
                          borderRadius: '16px',
                          padding: '1.1rem 1.25rem'
                        }}
                      >
                        <div style={{ fontSize: '1rem', fontWeight: 800, color: '#ffffff', marginBottom: '0.35rem' }}>
                          Save this {smsConfirm.candidate.isIncome ? 'credit' : 'debit'} of{' '}
                          <span style={{ color: smsConfirm.candidate.isIncome ? '#34d399' : '#f87171' }}>
                            {smsConfirm.candidate.isIncome ? '+' : '-'}₹{formatINR(smsConfirm.candidate.amount)}
                          </span>
                          ?
                        </div>
                        <div style={{ fontSize: '0.85rem', color: '#cbd5e1', marginBottom: '0.35rem' }}>
                          {smsConfirm.candidate.merchant} • {smsConfirm.candidate.category} • {smsConfirm.candidate.date}
                        </div>
                        <div style={{ fontSize: '0.88rem', color: '#e2e8f0', marginBottom: '0.75rem' }}>
                          Wallet balance: ₹{formatINR(smsConfirm.balanceBefore)} &rarr;{' '}
                          <strong style={{ color: smsConfirm.candidate.isIncome ? '#34d399' : '#f87171' }}>
                            {smsConfirm.balanceAfter < 0 ? '-' : ''}₹{formatINR(smsConfirm.balanceAfter)}
                          </strong>
                        </div>

                        {smsConfirm.duplicate?.kind === 'similar' && (
                          <div style={{ fontSize: '0.84rem', color: '#fde68a', marginBottom: '0.75rem' }}>
                            ⚠️ A transaction with the same type, amount, date and description already exists
                            ("{smsConfirm.duplicate.match.merchant || smsConfirm.duplicate.match.name}"). Save only if this is a separate transaction.
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={handleConfirmSmsSave}
                            style={{
                              flex: 1,
                              minWidth: '200px',
                              padding: '0.8rem 1.4rem',
                              borderRadius: '12px',
                              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                              color: '#ffffff',
                              fontSize: '0.95rem',
                              fontWeight: 800,
                              border: '1px solid rgba(255,255,255,0.25)',
                              cursor: 'pointer'
                            }}
                          >
                            {smsConfirm.duplicate?.kind === 'similar' ? 'Save Anyway' : 'Yes, Save to Wallet'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSmsConfirm(null)}
                            style={{
                              padding: '0.8rem 1.4rem',
                              borderRadius: '12px',
                              background: 'rgba(255, 255, 255, 0.09)',
                              color: '#e2e8f0',
                              fontSize: '0.88rem',
                              fontWeight: 600,
                              border: '1px solid rgba(255,255,255,0.18)',
                              cursor: 'pointer'
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ color: '#fca5a5', fontSize: '0.9rem' }}>
                    Paste an SMS that says an amount was credited to or debited from your account, or click a Demo SMS button.
                  </div>
                )}
              </div>
            )}

            {/* 4. Recently Saved Bank SMS (each one confirmed by the user) */}
            {auditLog.length > 0 && (
              <div style={{
                background: 'rgba(7, 21, 46, 0.7)',
                borderRadius: '18px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                padding: '1.25rem 1.5rem',
                marginTop: '1.5rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '1.1rem' }}>📜</span>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0, color: '#f8fafc' }}>
                      Recently Saved Bank SMS ({auditLog.length})
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() => { clearBankNotificationAuditLog(); setAuditLog([]); }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#94a3b8',
                      fontSize: '0.76rem',
                      cursor: 'pointer',
                      textDecoration: 'underline'
                    }}
                  >
                    Clear History
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '280px', overflowY: 'auto' }}>
                  {auditLog.slice(0, 8).map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(255, 255, 255, 0.08)',
                        borderRadius: '12px',
                        padding: '0.75rem 1rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '0.5rem'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <span style={{ fontSize: '1.25rem' }}>{item.bankIcon || '🏛️'}</span>
                        <div>
                          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#ffffff' }}>
                            {item.merchant}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                            {item.bankName} • {item.category} • <span style={{ color: '#7dd3fc' }}>{item.source || 'Auto'}</span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{
                            fontSize: '1rem',
                            fontWeight: 800,
                            color: item.isIncome ? '#34d399' : '#f43f5e'
                          }}>
                            {item.isIncome ? '+' : '-'}₹{item.amount?.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#6ee7b7', fontWeight: 600 }}>
                            ✓ Saved
                          </div>
                        </div>

                        {item.txId && (
                          <button
                            type="button"
                            onClick={() => handleUndoTransaction(item.txId)}
                            style={{
                              padding: '0.35rem 0.65rem',
                              borderRadius: '8px',
                              background: 'rgba(244, 63, 94, 0.15)',
                              color: '#fca5a5',
                              border: '1px solid rgba(244, 63, 94, 0.35)',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                            title="Undo this transaction"
                          >
                            ↩ Undo
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* MODE 2: AI RECEIPT & BILL OCR SCANNER                          */}
        {/* ============================================================== */}
        {collectionMode === 'ocr' && (
          <div>
            {/* Upload Area */}
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '2rem 1.5rem',
                borderRadius: '20px',
                background: 'rgba(7, 21, 46, 0.6)',
                border: '2px dashed rgba(139, 92, 246, 0.45)',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                textAlign: 'center'
              }}
              onMouseEnter={(e) => e.currentTarget.style.borderColor = '#8b5cf6'}
              onMouseLeave={(e) => e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.45)'}
              >
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleOcrFileUpload}
                  style={{ display: 'none' }}
                />
                <span style={{ fontSize: '2.5rem', marginBottom: '0.6rem' }}>📸</span>
                <span style={{ fontSize: '1.05rem', fontWeight: 700, color: '#ffffff' }}>
                  Upload Receipt / Bill Photo
                </span>
                <span style={{ fontSize: '0.82rem', color: '#93c5fd', marginTop: '0.2rem' }}>
                  Drop PNG, JPG or camera capture (Powered by Tesseract.js Neural OCR)
                </span>
              </label>
            </div>

            {/* Quick Test Receipt Samples */}
            <div style={{ marginBottom: '1.75rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.6rem' }}>
                Or test with sample digital receipts:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {SAMPLE_RECEIPTS.map((receipt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => loadSampleReceipt(receipt)}
                    style={{
                      background: activeSampleReceipt?.name === receipt.name ? 'rgba(139, 92, 246, 0.3)' : 'rgba(255, 255, 255, 0.08)',
                      border: `1px solid ${activeSampleReceipt?.name === receipt.name ? 'rgba(139, 92, 246, 0.6)' : 'rgba(255, 255, 255, 0.15)'}`,
                      borderRadius: '10px',
                      padding: '0.45rem 0.85rem',
                      color: '#e2e8f0',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <span>🧾</span>
                    <span>{receipt.name}</span>
                    <span style={{ color: '#c4b5fd', fontSize: '0.75rem' }}>(₹{receipt.amount})</span>
                  </button>
                ))}
              </div>
            </div>

            {/* OCR Live Progress Bar */}
            {ocrScanning && (
              <div style={{
                background: 'rgba(8, 22, 48, 0.9)',
                borderRadius: '16px',
                padding: '1.25rem',
                marginBottom: '1.5rem',
                border: '1px solid rgba(139, 92, 246, 0.4)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  <span style={{ color: '#c4b5fd' }}>{ocrProgress.status}</span>
                  <span style={{ color: '#ffffff' }}>{ocrProgress.progress}%</span>
                </div>
                <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.1)', borderRadius: '9999px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${ocrProgress.progress}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #8b5cf6, #ec4899)',
                    transition: 'width 0.3s ease'
                  }} />
                </div>
              </div>
            )}

            {/* OCR Parsed Result Breakdown Card */}
            {ocrResult && !ocrScanning && (
              <div style={{
                background: 'rgba(8, 22, 48, 0.88)',
                borderRadius: '20px',
                border: '1px solid rgba(139, 92, 246, 0.4)',
                padding: '1.5rem',
                marginBottom: '1.5rem',
                boxShadow: '0 12px 35px rgba(0,0,0,0.35)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span style={{ fontSize: '1.3rem' }}>🧾</span>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>
                      AI Extracted Bill Summary
                    </h3>
                  </div>
                  <span style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    padding: '0.25rem 0.7rem',
                    borderRadius: '9999px',
                    background: 'rgba(139, 92, 246, 0.25)',
                    color: '#c4b5fd',
                    border: '1px solid rgba(139, 92, 246, 0.4)'
                  }}>
                    Neural OCR Verified
                  </span>
                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                  gap: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  {/* Total Amount */}
                  <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '0.9rem', borderRadius: '14px' }}>
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                      Total Bill Amount
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#f43f5e', marginTop: '0.2rem' }}>
                      -₹{ocrResult.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                  </div>

                  {/* Store / Merchant */}
                  <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '0.9rem', borderRadius: '14px' }}>
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                      Store / Merchant
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#ffffff', marginTop: '0.2rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {ocrResult.merchant}
                    </div>
                  </div>

                  {/* Auto-Category */}
                  <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '0.9rem', borderRadius: '14px' }}>
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                      Category Tag
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#a78bfa', marginTop: '0.2rem' }}>
                      🏷️ {ocrResult.category}
                    </div>
                  </div>

                  {/* Date */}
                  <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '0.9rem', borderRadius: '14px' }}>
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                      Receipt Date
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 600, color: '#cbd5e1', marginTop: '0.2rem' }}>
                      📅 {ocrResult.date}
                    </div>
                  </div>
                </div>

                {/* Line Items Breakdown */}
                {ocrResult.items && ocrResult.items.length > 0 && (
                  <div style={{
                    background: 'rgba(255, 255, 255, 0.04)',
                    borderRadius: '12px',
                    padding: '0.85rem 1rem',
                    marginBottom: '1.25rem'
                  }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
                      Detected Line Items ({ocrResult.items.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      {ocrResult.items.map((it, i) => (
                        <div key={i} style={{ fontSize: '0.82rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{ color: '#8b5cf6' }}>•</span>
                          <span>{it}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleSaveOcrTransaction}
                    style={{
                      flex: 1,
                      minWidth: '220px',
                      padding: '0.85rem 1.6rem',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
                      color: '#ffffff',
                      fontSize: '0.95rem',
                      fontWeight: 700,
                      border: '1px solid rgba(255,255,255,0.25)',
                      boxShadow: '0 6px 20px rgba(139, 92, 246, 0.4)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem'
                    }}
                  >
                    <span>📸 Approve & Save Receipt to Ledger</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => transferToManualForm(ocrResult, false)}
                    style={{
                      padding: '0.85rem 1.4rem',
                      borderRadius: '12px',
                      background: 'rgba(255, 255, 255, 0.09)',
                      color: '#e2e8f0',
                      fontSize: '0.88rem',
                      fontWeight: 600,
                      border: '1px solid rgba(255,255,255,0.18)',
                      cursor: 'pointer'
                    }}
                  >
                    ✏️ Edit in Form
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* MODE 3: MANUAL TRANSACTION FORM                                */}
        {/* ============================================================== */}
        {collectionMode === 'manual' && (
          <div>
            {/* 1. Transaction Type Toggle */}
            <div style={{
              display: 'flex',
              justifyContent: 'center',
              marginBottom: '1.75rem'
            }}>
              <div style={{
                display: 'inline-flex',
                background: 'rgba(8, 22, 48, 0.7)',
                padding: '0.35rem',
                borderRadius: '9999px',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                gap: '0.4rem',
                boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
              }}>
                <button
                  type="button"
                  onClick={() => {
                    setTransactionType('expense');
                    setCategory('Food & Groceries');
                    setErrorMessage('');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.55rem 1.6rem',
                    borderRadius: '9999px',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    backgroundColor: transactionType === 'expense' ? '#2563eb' : 'transparent',
                    color: transactionType === 'expense' ? '#ffffff' : '#bfdbfe',
                    boxShadow: transactionType === 'expense' ? '0 4px 15px rgba(37, 99, 235, 0.45)' : 'none',
                    border: transactionType === 'expense' ? '1px solid rgba(255, 255, 255, 0.25)' : '1px solid transparent',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <span>💸</span> Expense
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTransactionType('income');
                    setCategory('Salary / Payroll');
                    setErrorMessage('');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.55rem 1.6rem',
                    borderRadius: '9999px',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    backgroundColor: transactionType === 'income' ? '#10b981' : 'transparent',
                    color: transactionType === 'income' ? '#ffffff' : '#bfdbfe',
                    boxShadow: transactionType === 'income' ? '0 4px 15px rgba(16, 185, 129, 0.45)' : 'none',
                    border: transactionType === 'income' ? '1px solid rgba(255, 255, 255, 0.25)' : '1px solid transparent',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <span>💰</span> Income
                </button>
              </div>
            </div>

            <form onSubmit={handleManualSubmit}>
              {/* Amount & Date */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '1.25rem',
                marginBottom: '1.5rem'
              }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.4rem' }}>
                    Amount (₹) *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#93c5fd', fontWeight: 700, fontSize: '1.1rem' }}>
                      ₹
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.85rem 1rem 0.85rem 2.4rem',
                        borderRadius: '14px',
                        background: 'rgba(7, 21, 46, 0.75)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        color: '#ffffff',
                        fontSize: '1.15rem',
                        fontWeight: 700,
                        outline: 'none',
                        boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.4rem' }}>
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.85rem 1rem',
                      borderRadius: '14px',
                      background: 'rgba(7, 21, 46, 0.75)',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      color: '#ffffff',
                      fontSize: '0.98rem',
                      outline: 'none',
                      boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
                    }}
                  />
                </div>
              </div>

              {/* Merchant / Description */}
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.4rem' }}>
                  Merchant / Payee Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Swiggy, Amazon, Uber, Employer..."
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.85rem 1rem',
                    borderRadius: '14px',
                    background: 'rgba(7, 21, 46, 0.75)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#ffffff',
                    fontSize: '0.95rem',
                    outline: 'none',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
                  }}
                />
              </div>

              {/* Category Selection */}
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.6rem' }}>
                  Select Category *
                </label>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: '0.6rem'
                }}>
                  {currentCategories.map((cat, idx) => {
                    const isSelected = category === cat.label;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCategory(cat.label)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.65rem 0.85rem',
                          borderRadius: '12px',
                          border: isSelected ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.12)',
                          backgroundColor: isSelected ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                          color: '#ffffff',
                          cursor: 'pointer',
                          fontSize: '0.82rem',
                          fontWeight: isSelected ? 700 : 500,
                          textAlign: 'left',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <span style={{ fontSize: '1.1rem' }}>{cat.icon}</span>
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment Method */}
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.4rem' }}>
                  Payment Method / Source
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.85rem 1rem',
                    borderRadius: '14px',
                    background: 'rgba(7, 21, 46, 0.85)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#ffffff',
                    fontSize: '0.95rem',
                    outline: 'none',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
                  }}
                >
                  {paymentMethods.map((m, idx) => (
                    <option key={idx} value={m} style={{ background: '#0a192f', color: '#ffffff' }}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {/* Notes */}
              <div style={{ marginBottom: '1.75rem' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#bfdbfe', marginBottom: '0.4rem' }}>
                  Transaction Notes / Memo (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Additional context or remarks..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.85rem 1rem',
                    borderRadius: '14px',
                    background: 'rgba(7, 21, 46, 0.75)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#ffffff',
                    fontSize: '0.95rem',
                    outline: 'none',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.3)'
                  }}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  style={{
                    flex: 1,
                    minWidth: '220px',
                    padding: '0.9rem 2rem',
                    borderRadius: '14px',
                    backgroundColor: transactionType === 'income' ? '#10b981' : '#2563eb',
                    color: '#ffffff',
                    fontSize: '0.98rem',
                    fontWeight: 700,
                    border: '1px solid rgba(255, 255, 255, 0.25)',
                    boxShadow: transactionType === 'income' 
                      ? '0 6px 20px rgba(16, 185, 129, 0.4)' 
                      : '0 6px 20px rgba(37, 99, 235, 0.4)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <span>💾</span>
                  <span>{transactionType === 'income' ? 'Save Income to Ledger' : 'Save Expense to Ledger'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAmount('');
                    setMerchant('');
                    setNotes('');
                    setErrorMessage('');
                  }}
                  style={{
                    padding: '0.9rem 1.6rem',
                    borderRadius: '14px',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    color: '#e2e8f0',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    border: '1px solid rgba(255, 255, 255, 0.16)',
                    cursor: 'pointer'
                  }}
                >
                  Reset
                </button>
              </div>
            </form>
          </div>
        )}

      </div>

      <style>{`
        .add-expense-card {
          background: linear-gradient(135deg, rgba(22, 61, 125, 0.65) 0%, rgba(9, 26, 56, 0.88) 100%);
          backdrop-filter: blur(24px);
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 26px;
          padding: 2.2rem 2.4rem;
          box-shadow: 0 25px 60px rgba(0, 0, 0, 0.5);
          position: relative;
          width: 100%;
          box-sizing: border-box;
        }

        .add-expense-tabs {
          display: inline-flex;
          background: rgba(9, 26, 56, 0.85);
          padding: 0.35rem;
          border-radius: 18px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          gap: 0.35rem;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.4);
          max-width: 100%;
          flex-wrap: wrap;
          justify-content: center;
        }

        .add-expense-tab-btn {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.65rem 1.3rem;
          border-radius: 14px;
          font-size: 0.92rem;
          font-weight: 700;
          color: #bfdbfe;
          background: transparent;
          border: 1px solid transparent;
          cursor: pointer;
          transition: all 0.2s ease;
          white-space: nowrap;
        }

        .add-expense-tab-btn:hover:not(.active-sms):not(.active-ocr):not(.active-manual) {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.15);
        }

        .add-expense-tab-btn.active-sms,
        .add-expense-tab-btn.active-ocr,
        .add-expense-tab-btn.active-manual {
          background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
          color: #ffffff;
          box-shadow: 0 4px 18px rgba(37, 99, 235, 0.45), inset 0 1px 1px rgba(255, 255, 255, 0.3);
          border-color: rgba(255, 255, 255, 0.28);
        }

        @media (max-width: 768px) {
          .add-expense-card {
            padding: 1.5rem 1.25rem;
            border-radius: 22px;
          }
        }

        @media (max-width: 640px) {
          .add-expense-tabs {
            width: 100%;
            border-radius: 16px;
            padding: 0.25rem;
            gap: 0.25rem;
          }
          .add-expense-tab-btn {
            flex: 1 1 0;
            justify-content: center;
            padding: 0.55rem 0.45rem;
            font-size: 0.8rem;
            gap: 0.3rem;
            border-radius: 12px;
          }
        }

        @media (max-width: 380px) {
          .add-expense-card {
            padding: 1.15rem 0.85rem;
            border-radius: 18px;
          }
          .add-expense-tab-btn {
            padding: 0.45rem 0.25rem;
            font-size: 0.72rem;
            gap: 0.2rem;
          }
        }
      `}</style>
    </div>
  );
}

