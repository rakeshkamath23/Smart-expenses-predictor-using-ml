from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

from . import views
from .models import Expense
from .parser import parse_bank_message

SALARY_SMS = 'Dear Customer, Your A/C XX1234 has been credited with INR 40000.00 towards SALARY on 01-Dec-2026.'
AMAZON_SMS = 'Dear Customer, Your A/C XX1234 has been debited with INR 2500.00 towards AMAZON on 02-Dec-2026.'


class ParserTests(SimpleTestCase):
    def test_salary_credit(self):
        p = parse_bank_message(SALARY_SMS)
        self.assertTrue(p['success'])
        self.assertTrue(p['is_income'])
        self.assertEqual(p['amount'], 40000.0)
        self.assertEqual(p['merchant'], 'Salary')
        self.assertEqual(p['date'], '2026-12-01')
        self.assertEqual(p['account_ref'], 'XX1234')
        self.assertEqual(p['bank_name'], 'Bank Alert')  # "credited" must not be read as CRED

    def test_amazon_debit(self):
        p = parse_bank_message(AMAZON_SMS)
        self.assertTrue(p['success'])
        self.assertFalse(p['is_income'])
        self.assertEqual(p['amount'], 2500.0)
        self.assertEqual(p['category'], 'Shopping')

    def test_balance_is_not_the_amount(self):
        p = parse_bank_message('Avl Bal Rs 50,000.00. A/c XX4028 debited by Rs 540.00 on 23-Oct-26 info UPI-SWIGGY.')
        self.assertEqual(p['amount'], 540.0)
        self.assertEqual(p['category'], 'Food')

    def test_word_boundaries_and_default_category(self):
        self.assertEqual(parse_bank_message('Rs 300 debited via UPI to RAMESH KUMAR on 05-Dec-2026')['category'], 'Other')

    def test_invalid_inputs(self):
        self.assertFalse(parse_bank_message('')['success'])
        self.assertFalse(parse_bank_message('Your OTP is 482910')['success'])
        self.assertFalse(parse_bank_message('A/c XX1234 debited towards AMAZON on 02-Dec-2026')['success'])
        self.assertFalse(parse_bank_message('A/c XX1234 debited with INR 50 towards AMAZON on 31-Feb-2026')['success'])

    def test_full_account_number_masked(self):
        p = parse_bank_message('Your A/c 123456789012 has been debited with INR 100.00 towards UBER on 05-Dec-2026.')
        self.assertNotIn('123456789012', p['raw_message'])
        self.assertEqual(p['account_ref'], 'XX9012')


class WebhookSecurityTests(SimpleTestCase):
    databases = {'default'}

    def setUp(self):
        self.client = APIClient()
        views.RECENT_WEBHOOK_NOTIFICATIONS.clear()

    @override_settings(BANK_WEBHOOK_TOKEN='')
    def test_disabled_without_token_setting(self):
        res = self.client.post('/api/bank-notifications/webhook/', {'message': AMAZON_SMS}, format='json')
        self.assertEqual(res.status_code, 503)

    @override_settings(BANK_WEBHOOK_TOKEN='s3cret')
    def test_rejects_wrong_token(self):
        res = self.client.post('/api/bank-notifications/webhook/', {'message': AMAZON_SMS}, format='json',
                               HTTP_X_WEBHOOK_TOKEN='nope')
        self.assertEqual(res.status_code, 401)
        self.assertEqual(self.client.get('/api/bank-notifications/recent/').status_code, 401)
        self.assertEqual(self.client.delete('/api/bank-notifications/recent/').status_code, 401)

    @override_settings(BANK_WEBHOOK_TOKEN='s3cret')
    def test_accepts_valid_token_and_does_not_write_expenses(self):
        before = Expense.objects.count()
        res = self.client.post('/api/bank-notifications/webhook/', {'message': AMAZON_SMS}, format='json',
                               HTTP_X_WEBHOOK_TOKEN='s3cret')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data['parsed']['status'], 'pending_review')
        self.assertEqual(Expense.objects.count(), before)
        recent = self.client.get('/api/bank-notifications/recent/', HTTP_X_WEBHOOK_TOKEN='s3cret')
        self.assertEqual(len(recent.data['notifications']), 1)

    @override_settings(BANK_WEBHOOK_TOKEN='s3cret')
    def test_rejects_oversized_message(self):
        res = self.client.post('/api/bank-notifications/webhook/', {'message': 'x' * 2000}, format='json',
                               HTTP_X_WEBHOOK_TOKEN='s3cret')
        self.assertEqual(res.status_code, 400)
