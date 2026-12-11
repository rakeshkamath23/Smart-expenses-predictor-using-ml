import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getStoredTransactions } from '../../utils/transactionStore';
import Interactive3DCard from '../../components/Interactive3DCard';
import { getStoredUser } from '../../utils/userStore';
import {
  calculateWalletSummary,
  getInitialBalance,
  setInitialBalance,
  formatINR,
  sortByDateDesc,
  WALLET_UPDATED_EVENT
} from '../../utils/walletBalance';

export default function Overview() {
  const [currency] = useState('₹');
  const [transactions, setTransactions] = useState(() => getStoredTransactions());
  const [initialBalance, setInitialBalanceState] = useState(() => getInitialBalance());
  const [editingInitial, setEditingInitial] = useState(false);
  const [initialInput, setInitialInput] = useState('');
  const [initialError, setInitialError] = useState('');

  useEffect(() => {
    const handleUpdate = () => {
      setTransactions(getStoredTransactions());
      setInitialBalanceState(getInitialBalance());
    };
    // 'storage' keeps other open tabs in sync too
    window.addEventListener('smart_expenses_transactions_updated', handleUpdate);
    window.addEventListener(WALLET_UPDATED_EVENT, handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('smart_expenses_transactions_updated', handleUpdate);
      window.removeEventListener(WALLET_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Live wallet figures: Current Balance = Initial Balance + Total Credits - Total Debits
  const wallet = calculateWalletSummary(transactions, initialBalance);
  const [balanceWhole, balanceDecimals] = formatINR(wallet.balance).split('.');
  const recentTransactions = sortByDateDesc(transactions).slice(0, 6);
  const topCategories = wallet.categoryBreakdown.slice(0, 5);

  const handleSaveInitialBalance = (e) => {
    e.preventDefault();
    const value = Number(initialInput);
    if (initialInput.trim() === '' || !Number.isFinite(value) || value < 0) {
      setInitialError('Enter an amount of ₹0 or more.');
      return;
    }
    setInitialBalance(value);
    setInitialError('');
    setEditingInitial(false);
  };

  const [primaryCard, setPrimaryCard] = useState(() => {
    const username = getStoredUser().username;
    try {
      const saved = localStorage.getItem('smart_expenses_cards');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const card = parsed.find((c) => c.isPrimary) || parsed[0];
          return username ? { ...card, nameOnCard: username } : card;
        }
      }
    } catch {
      // fallback
    }
    return {
      network: 'VISA',
      last4: '9286',
      nameOnCard: username || 'Cardholder',
      expiry: '08/32',
      theme: 'sapphire'
    };
  });

  useEffect(() => {
    const handleCardSync = () => {
      const username = getStoredUser().username;
      try {
        const saved = localStorage.getItem('smart_expenses_cards');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const card = parsed.find((c) => c.isPrimary) || parsed[0];
            setPrimaryCard(username ? { ...card, nameOnCard: username } : card);
            return;
          }
        }
      } catch {
        // fallback
      }
    };
    window.addEventListener('storage', handleCardSync);
    window.addEventListener('smart_expenses_cards_updated', handleCardSync);
    window.addEventListener('smart_expenses_user_updated', handleCardSync);
    return () => {
      window.removeEventListener('storage', handleCardSync);
      window.removeEventListener('smart_expenses_cards_updated', handleCardSync);
      window.removeEventListener('smart_expenses_user_updated', handleCardSync);
    };
  }, []);

  return (
    <div style={{ width: '100%', minWidth: 0 }}>
      {/* Upper Royal Sapphire Section */}
      <div className="overview-hero-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.5rem', width: '100%' }}>
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.9rem', color: '#93c5fd', fontWeight: 600 }}>Total Balance</span>
              <span style={{
                padding: '0.2rem 0.65rem',
                borderRadius: '9999px',
                background: 'rgba(56, 189, 248, 0.2)',
                fontSize: '0.75rem',
                color: '#38bdf8',
                fontWeight: 700
              }}>
                INR (₹)
              </span>
            </div>

            <div className="overview-balance-display">
              {wallet.balance < 0 ? '-' : ''}₹{balanceWhole}<span style={{ fontSize: '0.65em', opacity: 0.85 }}>.{balanceDecimals}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
              <div className="delta-pill-badge">
                <span>{wallet.monthNet < 0 ? '↘' : '↗'}</span>
                <span>
                  {wallet.monthChangePct !== null
                    ? `${wallet.monthChangePct >= 0 ? '+' : ''}${wallet.monthChangePct.toFixed(2)}% this month`
                    : `${wallet.monthNet < 0 ? '-' : '+'}₹${formatINR(wallet.monthNet)} this month`}
                </span>
              </div>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.3rem 0.75rem',
                borderRadius: '9999px',
                backgroundColor: 'rgba(52, 211, 153, 0.15)',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                color: '#6ee7b7',
                fontSize: '0.78rem',
                fontWeight: 700
              }}>
                <span>🛡️</span>
                <span>
                  {wallet.monthlySavingsRate !== null
                    ? `${wallet.monthlySavingsRate.toFixed(1)}% Monthly Savings Rate`
                    : 'Monthly Savings Rate: no income yet'}
                </span>
              </div>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.3rem 0.75rem',
                borderRadius: '9999px',
                backgroundColor: 'rgba(52, 211, 153, 0.15)',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                color: '#6ee7b7',
                fontSize: '0.78rem',
                fontWeight: 700
              }}>
                <span>💰</span>
                <span>Monthly Income {wallet.monthlyIncome > 0 ? '+' : ''}₹{formatINR(wallet.monthlyIncome)}</span>
              </div>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.3rem 0.75rem',
                borderRadius: '9999px',
                backgroundColor: 'rgba(248, 113, 113, 0.15)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: '#fca5a5',
                fontSize: '0.78rem',
                fontWeight: 700
              }}>
                <span>🧾</span>
                <span>Monthly Expenses {wallet.monthlyExpenses > 0 ? '-' : ''}₹{formatINR(wallet.monthlyExpenses)}</span>
              </div>
            </div>

            <p style={{ color: '#bfdbfe', fontSize: '0.88rem', marginTop: '1rem', maxWidth: '480px', lineHeight: 1.5 }}>
              Initial balance ₹{formatINR(wallet.initialBalance)} + credits ₹{formatINR(wallet.totalCredits)} − debits ₹{formatINR(wallet.totalDebits)}
              {' '}(calculated live from your saved transactions; {wallet.monthLabel} figures shown above).{' '}
              {!editingInitial && (
                <button
                  type="button"
                  onClick={() => { setInitialInput(String(wallet.initialBalance)); setInitialError(''); setEditingInitial(true); }}
                  style={{ background: 'none', border: 'none', padding: 0, color: '#7dd3fc', fontSize: 'inherit', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}
                >
                  Edit initial balance
                </button>
              )}
            </p>
            {editingInitial && (
              <form onSubmit={handleSaveInitialBalance} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                <label htmlFor="initial-balance-input" style={{ color: '#bfdbfe', fontSize: '0.82rem', fontWeight: 600 }}>
                  Initial balance (₹)
                </label>
                <input
                  id="initial-balance-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={initialInput}
                  onChange={(e) => setInitialInput(e.target.value)}
                  style={{ width: '140px', padding: '0.35rem 0.6rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(7, 21, 46, 0.6)', color: '#fff', fontSize: '0.85rem' }}
                />
                <button type="submit" style={{ padding: '0.35rem 0.8rem', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>
                  Save
                </button>
                <button type="button" onClick={() => { setEditingInitial(false); setInitialError(''); }} style={{ padding: '0.35rem 0.8rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.3)', background: 'transparent', color: '#cbd5e1', fontSize: '0.8rem', cursor: 'pointer' }}>
                  Cancel
                </button>
                {initialError && <span style={{ color: '#fca5a5', fontSize: '0.8rem' }}>{initialError}</span>}
              </form>
            )}
          </div>

          {/* Realistic 3D Interactive Payment Card */}
          <div
            className="overview-card-container"
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              width: '100%',
              maxWidth: '380px',
              flex: '1 1 320px',
              margin: '0 auto',
              minWidth: 0,
              boxSizing: 'border-box'
            }}
          >
            <Interactive3DCard card={primaryCard} />
          </div>
        </div>
      </div>

      {/* Porcelain Lower Sheet Container */}
      <div className="sheet-porcelain" style={{ borderRadius: '28px' }}>
        {/* Quick Action Pills */}
        <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap', marginBottom: '2rem' }}>
          <Link to="/dashboard/add-expense" className="pill-action-btn">
            <span>↗</span>
            <span>Deposit / Add</span>
          </Link>
          <Link to="/dashboard/analysis" className="pill-action-btn" style={{ background: '#eff6ff', color: '#2563eb', borderColor: '#bfdbfe' }}>
            <span>🔮</span>
            <span>Bubble Visualizer</span>
          </Link>
          <Link to="/dashboard/investments" className="pill-action-btn" style={{ background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }}>
            <span>📈</span>
            <span>Investments & SIPs</span>
          </Link>
          <Link to="/dashboard/budget" className="pill-action-btn">
            <span>⇄</span>
            <span>Transfer / Budget</span>
          </Link>
          <Link to="/dashboard/add-expense" className="pill-action-btn">
            <span>↘</span>
            <span>Withdraw / Spend</span>
          </Link>
          <Link to="/dashboard/prediction" className="pill-action-btn" style={{ background: '#eff6ff', color: '#2563eb', borderColor: '#bfdbfe' }}>
            <span>🤖</span>
            <span>ML Prediction</span>
          </Link>
        </div>

        {/* 3D Bubble Analytics Feature Card */}
        <div style={{
          marginBottom: '2.5rem',
          padding: '1.5rem',
          borderRadius: '24px',
          background: 'linear-gradient(135deg, #0d2857 0%, #153a77 60%, #0a1e42 100%)',
          color: '#ffffff',
          boxShadow: '0 15px 35px rgba(8, 22, 48, 0.4)',
          border: '1px solid rgba(255, 255, 255, 0.15)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.02em' }}>
                🔮 Category Bubble Analytics
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#93c5fd', margin: 0 }}>
                Share of your recorded spending by category, calculated from saved transactions.
              </p>
            </div>
            <Link to="/dashboard/analysis" className="btn btn-primary" style={{ padding: '0.55rem 1.25rem', fontSize: '0.85rem' }}>
              Open Full Spheres &rarr;
            </Link>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' }}>
            {topCategories.length === 0 && (
              <div style={{ fontSize: '0.85rem', color: '#93c5fd' }}>No expenses recorded yet.</div>
            )}
            {topCategories.map((cat) => (
              <div key={cat.category} title={`₹${formatINR(cat.amount)}`} style={{ padding: '0.85rem', borderRadius: '16px', background: 'rgba(255, 255, 255, 0.08)', border: '1px solid rgba(255, 255, 255, 0.15)', textAlign: 'center' }}>
                <div style={{ fontSize: '1.4rem' }}>{cat.icon}</div>
                <div style={{ fontSize: '0.78rem', color: '#93c5fd', marginTop: '0.2rem' }}>{cat.category}</div>
                <div style={{ fontSize: '1rem', fontWeight: 800, marginTop: '0.15rem' }}>{cat.pct.toFixed(1)}%</div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Transactions List */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-dark)' }}>
              Recent Transactions
            </h3>
            <Link to="/dashboard/history" style={{ fontSize: '0.85rem', color: '#2563eb', fontWeight: 600 }}>
              View All &rarr;
            </Link>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {recentTransactions.length === 0 && (
              <div className="card-white" style={{ padding: '1.1rem 1.35rem', color: 'var(--text-dark-subtle)', fontSize: '0.9rem' }}>
                No transactions yet. Add one from Add Expense.
              </div>
            )}
            {recentTransactions.map((tx) => (
              <div
                key={tx.id}
                className="card-white"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '1.1rem 1.35rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <div style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '50%',
                    background: tx.bg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.2rem',
                    fontWeight: 700,
                    color: tx.isIncome ? '#2563eb' : '#0f172a'
                  }}>
                    {tx.icon}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-dark)' }}>
                      {tx.name}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dark-subtle)', marginTop: '0.15rem' }}>
                      {tx.category} &bull; {tx.time}
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{
                    fontSize: '1.05rem',
                    fontWeight: 800,
                    color: tx.isIncome ? '#16a34a' : '#0f172a'
                  }}>
                    {tx.isIncome ? '+' : '-'}{currency}{Math.abs(tx.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                  <span className={`badge ${tx.isIncome ? 'badge-success' : 'badge-primary'}`} style={{ fontSize: '0.68rem', marginTop: '0.2rem' }}>
                    {tx.isIncome ? 'Received' : 'Settled'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Floating Dock Bar */}
        <div className="floating-dock-bar" style={{ marginTop: '2rem' }}>
          <Link to="/dashboard" className="dock-item-btn active" title="Cards & Balance">💳</Link>
          <Link to="/dashboard/analysis" className="dock-item-btn" title="Bubble Analytics">🔮</Link>
          <Link to="/dashboard/history" className="dock-item-btn" title="Transactions">🕒</Link>
          <Link to="/chat" className="dock-item-btn" title="AI Copilot">✦</Link>
          <Link to="/dashboard/profile" className="dock-item-btn" title="Settings">⚙️</Link>
        </div>
      </div>

      <style>{`
        .overview-hero-card {
          background: linear-gradient(135deg, rgba(22, 61, 125, 0.6) 0%, rgba(9, 26, 56, 0.8) 100%);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(255, 255, 255, 0.15);
          border-radius: 28px;
          padding: 2rem 2.25rem;
          margin-bottom: 2rem;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.4);
          position: relative;
          overflow: hidden;
          width: 100%;
          box-sizing: border-box;
        }

        .overview-balance-display {
          font-size: clamp(2.1rem, 7.5vw, 3.2rem);
          font-weight: 800;
          letter-spacing: -0.03em;
          color: #fff;
          text-shadow: 0 2px 20px rgba(0,0,0,0.3);
          line-height: 1.15;
          margin-top: 0.15rem;
        }

        @media (max-width: 768px) {
          .overview-hero-card {
            padding: 1.4rem 1.15rem;
            border-radius: 22px;
            margin-bottom: 1.25rem;
          }
          .overview-card-container {
            width: 100% !important;
            max-width: 100% !important;
            flex: 1 1 100% !important;
            margin-top: 0.5rem !important;
          }
        }

        @media (max-width: 420px) {
          .overview-hero-card {
            padding: 1.15rem 0.9rem;
            border-radius: 18px;
          }
          .overview-card-container {
            width: 100% !important;
            max-width: 100% !important;
            margin-top: 0.75rem !important;
          }
        }
      `}</style>
    </div>
  );
}
