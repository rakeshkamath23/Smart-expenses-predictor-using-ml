from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .ml import ForecastInputError, build_forecast


class ExpenseForecastView(APIView):
    """
    POST /api/predictions/forecast/
    Body: {"transactions": [{"date": "2026-12-01", "amount": -2500, "isIncome": false, "category": "Shopping & Apparel"}, ...]}

    Trains the forecasting model on the submitted history and returns next month's forecast.
    Nothing is stored. Authentication is not required because the transactions come from the
    caller's own browser storage.
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request, *args, **kwargs):
        try:
            result = build_forecast((request.data or {}).get('transactions'))
        except ForecastInputError as err:
            return Response({'error': str(err)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)
