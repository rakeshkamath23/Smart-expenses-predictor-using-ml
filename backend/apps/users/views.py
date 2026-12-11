from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

User = get_user_model()
INVALID_CREDENTIALS = 'Incorrect username/email or password.'


def user_payload(user):
    """Profile fields the frontend shows. Never includes the password hash."""
    return {
        'username': user.username,
        'email': user.email,
        'phone_number': getattr(user, 'phone_number', '') or '',
        'first_name': user.first_name,
        'last_name': user.last_name,
        'is_staff': user.is_staff,
        'is_superuser': user.is_superuser,
    }


class LoginView(APIView):
    """
    POST /api/auth/login/  {"username": "<username or email>", "password": "..."}
    Checks the credentials against Django's user table (the same accounts as /admin/).
    200 with the profile, 400 when a field is missing, 401 when the credentials are wrong.
    """
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request, *args, **kwargs):
        data = request.data or {}
        identifier = str(data.get('username') or '').strip()
        password = str(data.get('password') or '')
        if not identifier or not password:
            return Response({'error': 'Username/email and password are required.'}, status=status.HTTP_400_BAD_REQUEST)

        username = identifier
        if '@' in identifier:
            match = User.objects.filter(email__iexact=identifier).order_by('id').first()
            if match:
                username = match.get_username()
        else:
            match = User.objects.filter(username__iexact=identifier).order_by('id').first()
            if match:
                username = match.get_username()

        user = authenticate(request, username=username, password=password)
        if user is None:  # also None for inactive accounts
            return Response({'error': INVALID_CREDENTIALS}, status=status.HTTP_401_UNAUTHORIZED)
        return Response({'user': user_payload(user)})


class RegisterView(APIView):
    """
    POST /api/auth/register/  {"username", "email", "phone_number"?, "password"}
    Creates a regular (non-staff) user. 201 on success, 400 on invalid input, 409 when taken.
    """
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request, *args, **kwargs):
        data = request.data or {}
        username = str(data.get('username') or '').strip()
        email = str(data.get('email') or '').strip()
        phone = str(data.get('phone_number') or '').strip()[:20]
        password = str(data.get('password') or '')

        if not username or not email or not password:
            return Response({'error': 'Username, email and password are required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            User.username_validator(username)
            validate_email(email)
        except ValidationError as err:
            return Response({'error': ' '.join(err.messages)}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username__iexact=username).exists() or User.objects.filter(email__iexact=email).exists():
            return Response({'error': 'An account with this username or email already exists.'}, status=status.HTTP_409_CONFLICT)

        candidate = User(username=username, email=email)
        try:
            validate_password(password, user=candidate)
        except ValidationError as err:
            return Response({'error': ' '.join(err.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.create_user(username=username, email=email, password=password)
        if hasattr(user, 'phone_number') and phone:
            user.phone_number = phone
            user.save(update_fields=['phone_number'])
        return Response({'user': user_payload(user)}, status=status.HTTP_201_CREATED)
