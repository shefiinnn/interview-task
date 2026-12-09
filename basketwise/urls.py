from django.conf import settings
from django.http import FileResponse, Http404
from django.urls import path, re_path
from django.views.static import serve

from market import admin_api, views


def frontend(request):
    page = settings.WHITENOISE_ROOT / "index.html"
    if not page.exists():
        raise Http404("Build the frontend or use the Vite development server.")
    response = FileResponse(page.open("rb"), content_type="text/html")
    response["Cache-Control"] = "no-cache"
    return response


def frontend_asset(request, asset):
    response = serve(request, asset, document_root=settings.WHITENOISE_ROOT)
    if asset.startswith("assets/"):
        response["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


urlpatterns = [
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
    path("api/admin/vendors/", admin_api.vendors),
    path("api/admin/vendors/<int:pk>/", admin_api.vendor_decision),
    path("api/admin/products/", admin_api.products),
    path("api/admin/products/<int:pk>/", admin_api.product_detail),
    path("api/admin/categories/", admin_api.categories),
    path("api/admin/categories/<int:pk>/", admin_api.category_detail),
    re_path(r"^(?P<asset>(?:assets|groceries|avatars)/[\w.-]+|favicon\.svg)$", frontend_asset),
    re_path(r"^(?:|compare|shop(?:/\d+)?|cart|orders|account|vendor|admin(?:/(?:vendors|products|categories))?)/?$", frontend),
]
