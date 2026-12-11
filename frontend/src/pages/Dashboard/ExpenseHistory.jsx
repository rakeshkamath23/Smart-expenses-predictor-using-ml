import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getStoredTransactions } from '../../utils/transactionStore';
import { sortByDateDesc } from '../../utils/walletBalance';

// Where a transaction came from (older records have no explicit source field)
function getTransactionSource(tx) {
  if (tx.source) return tx.source;
  if (tx.time === 'Manual Entry') return 'Manual Entry';
  if (typeof tx.time === 'string' && tx.time.includes('Receipt OCR')) return 'Receipt OCR';
  if (typeof tx.time === 'string' && tx.time.startsWith('Auto (')) return 'Bank SMS';
  return 'Sample Data';
}

export default function ExpenseHistory() {
  const [filterCategory, setFilterCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [expenses, setExpenses] = useState(() => getStoredTransactions());

  useEffect(() => {
    const handleUpdate = () => {
      setExpenses(getStoredTransactions());
    };
    window.addEventListener('smart_expenses_transactions_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('smart_expenses_transactions_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Category filter options come from the categories actually used in the ledger
  const categoryOptions = [...new Set(expenses.map((item) => item.category).filter(Boolean))].sort();

  const search = searchTerm.trim().toLowerCase();
  const filteredExpenses = sortByDateDesc(expenses).filter((item) => {
    const matchCat = filterCategory === 'All' || item.category === filterCategory;
    const matchSearch = !search ||
                        (item.merchant || item.name || '').toLowerCase().includes(search) ||
                        (item.category || '').toLowerCase().includes(search) ||
                        (item.notes || '').toLowerCase().includes(search) ||
                        getTransactionSource(item).toLowerCase().includes(search);
    return matchCat && matchSearch;
  });

  return (
    <div>
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{ 
          fontSize: '2rem', 
          fontWeight: 800, 
          letterSpacing: '-0.02em', 
          marginBottom: '0.35rem',
          color: '#ffffff'
        }}>
          Recent Transactions
        </h1>
        <p style={{ color: 'var(--text-royal-muted)', fontSize: '0.95rem' }}>
          Activity ledger of your manual entries, scanned receipts and confirmed bank SMS.
        </p>
      </div>

      {/* Porcelain Sheet Container */}
      <div className="sheet-porcelain" style={{ borderRadius: '28px' }}>
        {/* Search & Filter Pill Bar */}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1.5rem' }}>
          <div style={{ flex: '1 1 180px', minWidth: 0, position: 'relative' }}>
            <input
              type="text"
              className="form-input"
              placeholder="Search by merchant, note, or category..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ paddingLeft: '2.5rem', background: '#f1f5f9', border: '1px solid #e2e8f0', width: '100%' }}
            />
            <span style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}>
              🔍
            </span>
          </div>

          <div style={{ flex: '1 1 140px', minWidth: 0 }}>
            <select
              className="form-select"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', width: '100%' }}
            >
              <option value="All">All Categories</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Transactions Table */}
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Category</th>
                <th>Payment Source</th>
                <th>Source</th>
                <th>Date & Time</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.map((exp) => (
                <tr key={exp.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <div style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        background: exp.isIncome ? '#eff6ff' : '#f1f5f9',
                        color: exp.isIncome ? '#2563eb' : '#0f172a',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1rem'
                      }}>
                        {exp.icon}
                      </div>
                      <span style={{ fontWeight: 700, color: 'var(--text-dark)' }}>{exp.merchant}</span>
                    </div>
                  </td>
                  <td>
                    <span style={{ 
                      padding: '0.25rem 0.65rem', 
                      borderRadius: '9999px', 
                      background: '#f1f5f9', 
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: '#475569'
                    }}>
                      {exp.category}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.85rem', color: '#64748b' }}>{exp.method}</td>
                  <td>
                    <span style={{
                      padding: '0.25rem 0.65rem',
                      borderRadius: '9999px',
                      background: getTransactionSource(exp) === 'Bank SMS' ? '#eff6ff' : '#f1f5f9',
                      color: getTransactionSource(exp) === 'Bank SMS' ? '#1d4ed8' : '#475569',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      whiteSpace: 'nowrap'
                    }}>
                      {getTransactionSource(exp) === 'Bank SMS' ? '✉ ' : ''}{getTransactionSource(exp)}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.85rem', color: '#64748b' }}>{exp.date}</td>
                  <td>
                    <span style={{
                      fontWeight: 800,
                      fontSize: '0.98rem',
                      color: exp.isIncome ? '#16a34a' : '#dc2626'
                    }}>
                      {exp.isIncome ? '+' : '-'}₹{Math.abs(Number(exp.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </td>
                  <td>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      background: exp.isIncome ? '#dcfce7' : '#fee2e2',
                      color: exp.isIncome ? '#15803d' : '#b91c1c'
                    }}>
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: exp.isIncome ? '#16a34a' : '#dc2626' }} />
                      {exp.isIncome ? 'Credit' : 'Debit'}
                    </span>
                  </td>
                </tr>
              ))}
              {filteredExpenses.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: '1.5rem' }}>
                    No transactions match your search or filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
