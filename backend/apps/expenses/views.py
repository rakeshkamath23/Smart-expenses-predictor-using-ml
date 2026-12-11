import hmac
from datetime import datetime

from django.conf import settings
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .parser import parse_bank_message

MAX_MESSAGE_LENGTH = 1000

# In-memory buffer of recently received SMS (per server process; cleared on restart).
# Messages are only parsed and held for review: nothing is saved to the database
# without the user confirming it in the app.
RECENT_WEBHOOK_NOTIFICATIONS = []


def _webhook_token_error(request):
    """
    The webhook endpoints require the shared secret configured in BANK_WEBHOOK_TOKEN,
    sent as the "X-Webhook-Token" header (or ?token=...). Without a configured token
    the endpoints are disabled.
    """
    expected = getattr(settings, 'BANK_WEBHOOK_TOKEN', '')
    if not expected:
        return Response(
            {"status": "disabled", "message": "Bank SMS webhook is disabled. Set BANK_WEBHOOK_TOKEN to enable it."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    supplied = request.headers.get('X-Webhook-Token') or request.query_params.get('token') or ''
    if not hmac.compare_digest(str(supplied), str(expected)):
        return Response({"status": "error", "message": "Invalid or missing webhook token."},
                        status=status.HTTP_401_UNAUTHORIZED)
    return None


@method_decorator(csrf_exempt, name='dispatch')
class BankNotificationWebhookView(APIView):
    """
    Webhook for an SMS-forwarder app (optional, advanced use).
    Payload: {"sender": "AD-SBIINB", "message": "...", "timestamp": "..."}
    Header:  X-Webhook-Token: <BANK_WEBHOOK_TOKEN>
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request, *args, **kwargs):
        error = _webhook_token_error(request)
        if error:
            return error

        data = request.data if isinstance(request.data, dict) else {}
        message_text = data.get('message') or data.get('text') or data.get('body') or data.get('sms') or ''
        sender = data.get('sender') or data.get('from') or data.get('address') or ''
        timestamp = data.get('timestamp') or datetime.now().isoformat()

        if not isinstance(message_text, str) or not message_text.strip():
            return Response(
                {"status": "error", "message": "No SMS text found in payload (expected 'message', 'text', or 'sms')"},
                status=status.HTTP_400_BAD_REQUEST
            )
        if len(message_text) > MAX_MESSAGE_LENGTH:
            return Response({"status": "error", "message": f"Message longer than {MAX_MESSAGE_LENGTH} characters."},
                            status=status.HTTP_400_BAD_REQUEST)

        parsed = parse_bank_message(message_text, str(sender))
        if not parsed.get("success"):
            return Response(
                {"status": "unparsed", "message": "Could not identify transaction details", "errors": parsed.get("errors", [])},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY
            )

        notification_entry = {
            "id": int(datetime.now().timestamp() * 1000),
            "sender": parsed["sender"],
            "raw_message": parsed["raw_message"],  # account numbers masked
            "bank_name": parsed["bank_name"],
            "amount": parsed["amount"],
            "is_income": parsed["is_income"],
            "merchant": parsed["merchant"],
            "category": parsed["category"],
            "payment_method": parsed["payment_method"],
            "date": parsed["date"],
            "ref_number": parsed["ref_number"],
            "account_ref": parsed["account_ref"],
            "timestamp": str(timestamp)[:40],
            "status": "pending_review",
        }

        RECENT_WEBHOOK_NOTIFICATIONS.insert(0, notification_entry)
        del RECENT_WEBHOOK_NOTIFICATIONS[50:]

        return Response({
            "status": "success",
            "message": "Bank SMS parsed and held for review. It is not saved until confirmed in the app.",
            "parsed": notification_entry
        }, status=status.HTTP_201_CREATED)


class BankNotificationRecentView(APIView):
    """Recently received webhook SMS (token required)."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, *args, **kwargs):
        error = _webhook_token_error(request)
        if error:
            return error
        since_id = request.query_params.get('since_id')
        if since_id:
            try:
                since_id_int = int(since_id)
                return Response({"notifications": [n for n in RECENT_WEBHOOK_NOTIFICATIONS if n['id'] > since_id_int]})
            except ValueError:
                pass
        return Response({"notifications": RECENT_WEBHOOK_NOTIFICATIONS})

    def delete(self, request, *args, **kwargs):
        error = _webhook_token_error(request)
        if error:
            return error
        RECENT_WEBHOOK_NOTIFICATIONS.clear()
        return Response({"status": "cleared", "message": "All recent notifications cleared"})


@method_decorator(csrf_exempt, name='dispatch')
class BankNotificationTestView(APIView):
    """Parses an SMS and returns the result without storing anything."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request, *args, **kwargs):
        data = request.data if isinstance(request.data, dict) else {}
        message = data.get('message', '')
        sender = data.get('sender', '')
        if not isinstance(message, str) or len(message) > MAX_MESSAGE_LENGTH:
            return Response({"error": f"'message' must be text of at most {MAX_MESSAGE_LENGTH} characters."},
                            status=status.HTTP_400_BAD_REQUEST)
        return Response({"parsed": parse_bank_message(message, str(sender))})
