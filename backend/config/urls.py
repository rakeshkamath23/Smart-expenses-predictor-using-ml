from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/bank-notifications/', include('apps.expenses.urls')),
    path('api/predictions/', include('apps.predictions.urls')),
    path('api/auth/', include('apps.users.urls')),
]
