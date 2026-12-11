"""
Expense forecasting with scikit-learn.

The frontend keeps transactions in the browser, so it POSTs them here and receives a
forecast for the month after the latest month that has expenses.

Model
-----
Training rows are (month, category) pairs built from the expense history. For every row:

    features = [month_of_year, lag_1, lag_2, rolling_mean_3, category one-hot]
    target   = total spent in that category in that month

A RandomForestRegressor is trained when there are enough rows (MIN_RF_ROWS); otherwise a
weighted moving average of the last three months is used and reported as such.

Accuracy (R² / MAE) is measured on a real hold-out: the model is retrained without the
latest month and scored on that month. With fewer than three months of history the metrics
are reported as unavailable instead of being invented.
"""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score

MAX_TRANSACTIONS = 5000
MIN_RF_ROWS = 6
N_ESTIMATORS = 200
RANDOM_STATE = 42


class ForecastInputError(ValueError):
    """Raised when the submitted transactions cannot be used."""


def _clean_transactions(transactions) -> pd.DataFrame:
    if not isinstance(transactions, list):
        raise ForecastInputError('"transactions" must be a list.')
    if len(transactions) > MAX_TRANSACTIONS:
        raise ForecastInputError(f'At most {MAX_TRANSACTIONS} transactions can be submitted.')

    rows = []
    for tx in transactions:
        if not isinstance(tx, dict) or tx.get('isIncome'):
            continue
        try:
            amount = abs(float(tx.get('amount', 0)))
            day = date.fromisoformat(str(tx.get('date', ''))[:10])
        except (TypeError, ValueError):
            continue
        if amount <= 0 or not np.isfinite(amount):
            continue
        category = str(tx.get('category') or 'Other Expenses')[:60]
        rows.append({'month': pd.Period(day, freq='M'), 'category': category, 'amount': amount})

    return pd.DataFrame(rows, columns=['month', 'category', 'amount'])


def _monthly_grid(expenses: pd.DataFrame) -> pd.DataFrame:
    """Category x month totals, including zero rows for months with no spend in a category."""
    totals = expenses.groupby(['month', 'category'], as_index=False)['amount'].sum()
    months = pd.period_range(totals['month'].min(), totals['month'].max(), freq='M')
    categories = sorted(totals['category'].unique())
    grid = pd.MultiIndex.from_product([months, categories], names=['month', 'category']).to_frame(index=False)
    grid = grid.merge(totals, on=['month', 'category'], how='left').fillna({'amount': 0.0})
    return grid.sort_values(['category', 'month']).reset_index(drop=True)


def _add_features(grid: pd.DataFrame) -> pd.DataFrame:
    g = grid.copy()
    by_cat = g.groupby('category')['amount']
    g['lag_1'] = by_cat.shift(1)
    g['lag_2'] = by_cat.shift(2).fillna(0.0)
    g['rolling_mean_3'] = by_cat.transform(lambda s: s.shift(1).rolling(3, min_periods=1).mean())
    g['month_of_year'] = g['month'].dt.month
    return g


def _feature_matrix(frame: pd.DataFrame, categories: list[str]) -> np.ndarray:
    base = frame[['month_of_year', 'lag_1', 'lag_2', 'rolling_mean_3']].to_numpy(dtype=float)
    one_hot = np.array([[1.0 if c == cat else 0.0 for cat in categories] for c in frame['category']])
    return np.hstack([base, one_hot]) if len(frame) else np.empty((0, 4 + len(categories)))


def _next_month_rows(grid: pd.DataFrame, target_month: pd.Period) -> pd.DataFrame:
    """Feature rows for the month to be forecast, built from the latest known months."""
    rows = []
    for category, series in grid.groupby('category'):
        amounts = series.sort_values('month')['amount'].tolist()
        rows.append({
            'month': target_month,
            'category': category,
            'month_of_year': target_month.month,
            'lag_1': amounts[-1],
            'lag_2': amounts[-2] if len(amounts) > 1 else 0.0,
            'rolling_mean_3': float(np.mean(amounts[-3:])),
        })
    return pd.DataFrame(rows)


def _weighted_average(grid: pd.DataFrame) -> dict[str, float]:
    weights = [3.0, 2.0, 1.0]
    result = {}
    for category, series in grid.groupby('category'):
        recent = series.sort_values('month')['amount'].tolist()[-3:][::-1]
        w = weights[:len(recent)]
        result[category] = float(np.dot(recent, w) / sum(w))
    return result


def _fit_forest(train: pd.DataFrame, categories: list[str]) -> RandomForestRegressor:
    model = RandomForestRegressor(n_estimators=N_ESTIMATORS, random_state=RANDOM_STATE, min_samples_leaf=1)
    model.fit(_feature_matrix(train, categories), train['amount'].to_numpy(dtype=float))
    return model


def _predict(grid: pd.DataFrame, target_month: pd.Period):
    """Returns (per-category predictions, per-tree totals or None, model name, training row count)."""
    categories = sorted(grid['category'].unique())
    featured = _add_features(grid)
    train = featured.dropna(subset=['lag_1'])

    if len(train) >= MIN_RF_ROWS and train['amount'].nunique() > 1:
        model = _fit_forest(train, categories)
        future = _next_month_rows(grid, target_month)
        x_future = _feature_matrix(future, categories)
        preds = np.clip(model.predict(x_future), 0, None)
        tree_totals = np.array([np.clip(t.predict(x_future), 0, None).sum() for t in model.estimators_])
        return dict(zip(future['category'], preds.tolist())), tree_totals, 'Random Forest Regression', len(train)

    return _weighted_average(grid), None, 'Weighted Moving Average', len(train)


def _holdout_metrics(grid: pd.DataFrame):
    """Retrain without the latest month and score the forecast of that month."""
    months = sorted(grid['month'].unique())
    if len(months) < 3:
        return None
    last = months[-1]
    history = grid[grid['month'] < last]
    actual = grid[grid['month'] == last].set_index('category')['amount']
    predicted, _, _, _ = _predict(history, last)
    common = [c for c in actual.index if c in predicted]
    if len(common) < 2:
        return None
    y_true = actual.loc[common].to_numpy(dtype=float)
    y_pred = np.array([predicted[c] for c in common])
    r2 = float(r2_score(y_true, y_pred)) if np.var(y_true) > 0 else None
    return {
        'r2': round(r2, 3) if r2 is not None else None,
        'mae': round(float(mean_absolute_error(y_true, y_pred)), 2),
        'evaluated_month': str(last),
    }


def build_forecast(transactions) -> dict:
    expenses = _clean_transactions(transactions)
    if expenses.empty:
        return {
            'engine': 'scikit-learn',
            'model': 'No expense history',
            'predicted_month': None,
            'last_month': None,
            'last_month_total': 0.0,
            'predicted_total': 0.0,
            'interval': [0.0, 0.0],
            'categories': [],
            'history': [],
            'training': {'transactions': 0, 'months': 0, 'rows': 0},
            'metrics': None,
        }

    grid = _monthly_grid(expenses)
    months = sorted(grid['month'].unique())
    last_month = months[-1]
    target_month = last_month + 1

    predictions, tree_totals, model_name, train_rows = _predict(grid, target_month)
    predicted_total = float(sum(predictions.values()))

    if tree_totals is not None:
        low, high = np.percentile(tree_totals, [2.5, 97.5])  # 95% band across the trees
    else:
        monthly_totals = grid.groupby('month')['amount'].sum().to_numpy(dtype=float)
        spread = 1.96 * float(np.std(monthly_totals)) if len(monthly_totals) > 1 else predicted_total * 0.1
        low, high = predicted_total - spread, predicted_total + spread
    low = max(0.0, min(float(low), predicted_total))
    high = max(float(high), predicted_total)

    history = grid.groupby('month', as_index=False)['amount'].sum()
    return {
        'engine': 'scikit-learn',
        'model': model_name,
        'predicted_month': str(target_month),
        'last_month': str(last_month),
        'last_month_total': round(float(grid[grid['month'] == last_month]['amount'].sum()), 2),
        'predicted_total': round(predicted_total, 2),
        'interval': [round(low, 2), round(high, 2)],
        'categories': sorted(
            [{'category': c, 'predicted': round(v, 2)} for c, v in predictions.items()],
            key=lambda item: item['predicted'],
            reverse=True,
        ),
        'history': [{'month': str(m), 'total': round(float(t), 2)} for m, t in zip(history['month'], history['amount'])],
        'training': {'transactions': int(len(expenses)), 'months': len(months), 'rows': int(train_rows)},
        'metrics': _holdout_metrics(grid),
    }
