from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import ContentChangesView, StudioExerciseViewSet, StudioFoodViewSet, StudioSummaryView

# Path converters: an ID that is not a UUID is a 404, not a database error.
router = DefaultRouter(use_regex_path=False)
router.register('foods', StudioFoodViewSet, basename='studio-food')
router.register('exercises', StudioExerciseViewSet, basename='studio-exercise')

urlpatterns = router.urls + [
    path('changes/', ContentChangesView.as_view()),
    path('summary/', StudioSummaryView.as_view()),
]
