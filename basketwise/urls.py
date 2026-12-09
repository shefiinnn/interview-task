from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, Http404
from django.urls import path, re_path

from market import views


def frontend(request):
    page = settings.WHITENOISE_ROOT / "index.html"
    if not page.exists():
        raise Http404("Build the frontend or use the Vite development server.")
    response = FileResponse(page.open("rb"), content_type="text/html")
    response["Cache-Control"] = "no-cache"
    return response


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/auth/session/", views.session),
    path("api/auth/login/", views.sign_in),
    path("api/auth/register/", views.register),
    path("api/auth/logout/", views.sign_out),
    path("api/categories/", views.categories),
    path("api/compare/", views.compare),
    path("api/products/", views.products),
    path("api/products/<int:pk>/", views.product_detail),
    path("api/checkout/", views.checkout),
    path("api/orders/", views.orders),
    path("api/vendor/application/", views.vendor_application),
    path("api/vendor/catalog/", views.vendor_catalog),
    path("api/vendor/listings/", views.vendor_listings),
    path("api/vendor/listings/<int:pk>/", views.vendor_listing),
    path("api/vendor/orders/", views.vendor_orders),
    path("api/vendor/orders/<int:pk>/status/", views.vendor_order_status),
    re_path(r"^(?:|compare|shop(?:/\d+)?|cart|orders|account|vendor)/?$", frontend),
]
