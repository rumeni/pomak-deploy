from django.contrib import admin
from django.urls import include, path

from core.health import health, ready
from accounts.cron import cleanup_auth_throttle_cron
from accounts.recovery_views import password_reset_email_worker
from coaching import public as coach_public
from notifications.views import push_worker

urlpatterns = [
    path('api/health/', health, name='health'),
    path('api/internal/cleanup-auth-throttle/', cleanup_auth_throttle_cron, name='cleanup-auth-throttle'),
    path('api/internal/password-reset-email/', password_reset_email_worker, name='password-reset-email-worker'),
    path('api/internal/push-deliver/', push_worker, name='push-worker'),
    path('api/ready/', ready, name='ready'),
    path('admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/coach/', include('coaching.urls')),
    # A listed coach's public profile: no account needed (shared links).
    path('api/public/coaches/<uuid:coach_id>/', coach_public.PublicCoachView.as_view(), name='public-coach'),
    path('api/public/coaches/<uuid:coach_id>/photo/', coach_public.PublicCoachPhotoView.as_view(), name='public-coach-photo'),
    path('api/public/coaches/<uuid:coach_id>/share/', coach_public.PublicCoachShareView.as_view(), name='public-coach-share'),
    path('api/progress/', include('progress.urls')),
    path('api/training/', include('training.urls')),
    path('api/nutrition/', include('nutrition.urls')),
    path('api/push/', include('notifications.urls')),
    path('api/schedule/', include('scheduling.urls')),
    path('api/studio/', include('studio.urls')),
]
