from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()


class AuthApiTests(TestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters between tests
        self.client = APIClient()
        self.admin = User.objects.create_superuser('siteadmin', 'admin@example.test', 'Str0ng-Pass!')

    def test_admin_can_sign_in_with_username(self):
        res = self.client.post('/api/auth/login/', {'username': 'siteadmin', 'password': 'Str0ng-Pass!'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['user']['is_superuser'])
        self.assertNotIn('password', res.data['user'])

    def test_sign_in_with_email_and_any_case(self):
        res = self.client.post('/api/auth/login/', {'username': 'ADMIN@example.test', 'password': 'Str0ng-Pass!'}, format='json')
        self.assertEqual(res.status_code, 200)
        res = self.client.post('/api/auth/login/', {'username': 'SiteAdmin', 'password': 'Str0ng-Pass!'}, format='json')
        self.assertEqual(res.status_code, 200)

    def test_wrong_password_and_unknown_user(self):
        res = self.client.post('/api/auth/login/', {'username': 'siteadmin', 'password': 'nope'}, format='json')
        self.assertEqual(res.status_code, 401)
        res = self.client.post('/api/auth/login/', {'username': 'ghost', 'password': 'nope'}, format='json')
        self.assertEqual(res.status_code, 401)

    def test_inactive_user_rejected(self):
        self.admin.is_active = False
        self.admin.save()
        res = self.client.post('/api/auth/login/', {'username': 'siteadmin', 'password': 'Str0ng-Pass!'}, format='json')
        self.assertEqual(res.status_code, 401)

    def test_missing_fields(self):
        res = self.client.post('/api/auth/login/', {'username': 'siteadmin'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_register_creates_regular_user(self):
        res = self.client.post('/api/auth/register/', {
            'username': 'newuser', 'email': 'new@example.test', 'phone_number': '+91 90000 00000', 'password': 'Tr1cky-Passw0rd'
        }, format='json')
        self.assertEqual(res.status_code, 201)
        user = User.objects.get(username='newuser')
        self.assertFalse(user.is_staff)
        self.assertTrue(user.check_password('Tr1cky-Passw0rd'))
        self.assertEqual(user.phone_number, '+91 90000 00000')

    def test_register_duplicate_and_weak_password(self):
        res = self.client.post('/api/auth/register/', {'username': 'SITEADMIN', 'email': 'x@example.test', 'password': 'Tr1cky-Passw0rd'}, format='json')
        self.assertEqual(res.status_code, 409)
        res = self.client.post('/api/auth/register/', {'username': 'weak', 'email': 'weak@example.test', 'password': 'password'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_login_is_rate_limited(self):
        for _ in range(10):
            self.client.post('/api/auth/login/', {'username': 'siteadmin', 'password': 'bad'}, format='json')
        res = self.client.post('/api/auth/login/', {'username': 'siteadmin', 'password': 'bad'}, format='json')
        self.assertEqual(res.status_code, 429)
