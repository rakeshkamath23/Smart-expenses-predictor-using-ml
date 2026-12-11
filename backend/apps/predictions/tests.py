from django.test import SimpleTestCase
from rest_framework.test import APIClient

from .ml import build_forecast


def expense(date, amount, category):
    return {'date': date, 'amount': -amount, 'isIncome': False, 'category': category}


class ForecastModelTests(SimpleTestCase):
    def test_empty_history(self):
        result = build_forecast([])
        self.assertEqual(result['predicted_total'], 0.0)
        self.assertIsNone(result['metrics'])

    def test_income_is_ignored(self):
        result = build_forecast([{'date': '2026-12-01', 'amount': 40000, 'isIncome': True, 'category': 'Salary / Payroll'}])
        self.assertEqual(result['training']['transactions'], 0)

    def test_single_month_uses_weighted_average(self):
        result = build_forecast([expense('2026-09-10', 1000, 'Food & Groceries'), expense('2026-09-12', 500, 'Bills & Utilities')])
        self.assertEqual(result['model'], 'Weighted Moving Average')
        self.assertEqual(result['last_month'], '2026-09')
        self.assertEqual(result['predicted_month'], '2026-10')
        self.assertAlmostEqual(result['predicted_total'], 1500.0)
        self.assertIsNone(result['metrics'])  # not enough history to measure accuracy honestly

    def test_random_forest_with_history(self):
        txs = []
        for i, month in enumerate(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']):
            txs.append(expense(f'{month}-05', 4000 + i * 200, 'Food & Groceries'))
            txs.append(expense(f'{month}-09', 1500 + i * 50, 'Transport & Commute'))
            txs.append(expense(f'{month}-15', 2000 + (i % 2) * 300, 'Bills & Utilities'))
        result = build_forecast(txs)
        self.assertEqual(result['model'], 'Random Forest Regression')
        self.assertEqual(result['predicted_month'], '2026-11')
        self.assertEqual(result['training']['months'], 6)
        self.assertGreater(result['predicted_total'], 0)
        low, high = result['interval']
        self.assertLessEqual(low, result['predicted_total'])
        self.assertGreaterEqual(high, result['predicted_total'])
        self.assertIsNotNone(result['metrics'])
        self.assertEqual(result['metrics']['evaluated_month'], '2026-10')
        self.assertEqual(len(result['history']), 6)

    def test_bad_rows_are_skipped(self):
        result = build_forecast([{'date': 'nope', 'amount': 5}, {'date': '2026-09-01', 'amount': 'x'}, 'junk',
                                 expense('2026-09-02', 100, 'Food & Groceries')])
        self.assertEqual(result['training']['transactions'], 1)


class ForecastApiTests(SimpleTestCase):
    def test_endpoint(self):
        client = APIClient()
        res = client.post('/api/predictions/forecast/', {'transactions': [expense('2026-09-02', 100, 'Food & Groceries')]},
                          format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['engine'], 'scikit-learn')

    def test_rejects_non_list(self):
        res = APIClient().post('/api/predictions/forecast/', {'transactions': 'abc'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_rejects_too_many(self):
        rows = [expense('2026-09-02', 1, 'Food & Groceries')] * 5001
        res = APIClient().post('/api/predictions/forecast/', {'transactions': rows}, format='json')
        self.assertEqual(res.status_code, 400)
