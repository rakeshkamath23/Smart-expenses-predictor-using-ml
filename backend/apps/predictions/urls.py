from django.urls import path

from .views import ExpenseForecastView

urlpatterns = [
    path('forecast/', ExpenseForecastView.as_view(), name='expense_forecast'),
]
