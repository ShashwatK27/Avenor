"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import include, path
from rest_framework_simplejwt.views import TokenRefreshView

from claims.views import ThrottledTokenObtainPairView, logout_view, register

urlpatterns = [
    path('admin/', admin.site.urls),

    # Auth: create an account (returns {access, refresh}, signed in right away).
    path('api/auth/register/', register, name='register'),
    # Auth: POST username+password here to get {access, refresh} tokens.
    path('api/auth/login/', ThrottledTokenObtainPairView.as_view(), name='token_obtain_pair'),
    # POST a refresh token here to get a fresh access token.
    path('api/auth/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    # Auth: blacklist a refresh token (real sign-out).
    path('api/auth/logout/', logout_view, name='logout'),

    # Everything else under /api/ is handled by the claims app's router.
    path('api/', include('claims.urls')),
]
