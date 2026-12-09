from uuid import uuid4

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import serializers as schemas
from .models import Category, Inventory, Listing, Order, Product, Vendor, VendorOrder
from .services import Conflict, comparison, place_order

LISTINGS = Listing.objects.select_related("product__category", "inventory", "vendor")
PUBLIC_LISTINGS = LISTINGS.filter(active=True, product__active=True, vendor__status=Vendor.Status.APPROVED)


def csrf_error(request, reason=""):
    return JsonResponse({"detail": "Your security token expired. Reload the page and try again."}, status=403)


def read(schema, data, **options):
    parser = schema(data=data, **options)
    parser.is_valid(raise_exception=True)
    return parser.validated_data


def account_data(request):
    user = request.user
    vendor = getattr(user, "vendor", None)
    return {
        "csrf": get_token(request),
        "demo": settings.DEMO_MODE,
        "demo_accounts": settings.DEMO_ACCOUNTS,
        "user": {
            "username": user.username, "name": user.first_name or user.username, "admin": user.is_staff,
            "vendor": {"name": vendor.name, "status": vendor.status} if vendor else None,
        } if user.is_authenticated else None,
    }


class AuthThrottle(AnonRateThrottle):
    rate = "20/min"
    scope = "account"


@api_view(["GET"])
def session(request):
    return Response(account_data(request))


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def sign_in(request):
    SessionAuthentication().enforce_csrf(request)
    credentials = read(schemas.Credentials, request.data)
    user = authenticate(request, **credentials)
    if user is None:
        return Response({"detail": "Username or password is incorrect."}, status=401)
    login(request, user)
    return Response(account_data(request))


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def register(request):
    SessionAuthentication().enforce_csrf(request)
    if request.user.is_authenticated:
        raise Conflict("Sign out before creating another account.")
    data = read(schemas.Registration, request.data)
    try:
        with transaction.atomic():
            user = get_user_model().objects.create_user(
                username=data["username"], password=data["password"], first_name=data["name"],
            )
            if data["store"]:
                Vendor.objects.create(owner=user, name=data["store"])
    except IntegrityError as error:
        raise Conflict("That username or store name is already in use.") from error
    login(request, user)
    return Response(account_data(request), status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def sign_out(request):
    logout(request)
    return Response(account_data(request))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def vendor_application(request):
    data = read(schemas.VendorApplication, request.data)
    if request.user.is_staff:
        raise PermissionDenied("Use a shopper account to apply as a vendor.")
    try:
        Vendor.objects.create(owner=request.user, name=data["store"])
    except IntegrityError as error:
        raise Conflict("This account already has an application or the store name is taken.") from error
    return Response(account_data(request), status=201)


@api_view(["GET"])
def categories(request):
    return Response(list(Category.objects.values("id", "name", "slug")))


@api_view(["GET"])
def compare(request):
    return Response(comparison(read(schemas.CompareFilters, request.query_params)))


@api_view(["GET"])
def products(request):
    filters = read(schemas.CatalogFilters, request.query_params)
    listings = PUBLIC_LISTINGS
    if filters["summary"]:
        listings = listings.defer("product__description")
    if filters["category"]:
        listings = listings.filter(product__category__slug=filters["category"])
    for word in filters["q"].split():
        listings = listings.filter(Q(product__name__icontains=word) | Q(product__brand__icontains=word))
    return Response([
        schemas.listing_data(listing, summary=filters["summary"]) for listing in listings.order_by("id")
    ])


@api_view(["GET"])
def product_detail(request, pk):
    summary = read(schemas.SummaryOptions, request.query_params)["summary"]
    listings = PUBLIC_LISTINGS.defer("product__description") if summary else PUBLIC_LISTINGS
    return Response(schemas.listing_data(get_object_or_404(listings, pk=pk), summary=summary))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def checkout(request):
    if not settings.DEMO_MODE:
        return Response({"detail": "Demo checkout is disabled."}, status=503)
    order, created = place_order(request.user, read(schemas.Checkout, request.data))
    return Response(schemas.order_data(order), status=201 if created else 200)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def orders(request):
    orders = Order.objects.filter(customer=request.user).select_related("payment").prefetch_related("vendor_orders__items")
    return Response([schemas.order_data(order) for order in orders])


def approved_vendor(request):
    vendor = getattr(request.user, "vendor", None)
    if not vendor or vendor.status != Vendor.Status.APPROVED:
        raise PermissionDenied("An approved vendor account is required.")
    return vendor


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def vendor_catalog(request):
    approved_vendor(request)
    products = Product.objects.filter(active=True, owner__isnull=True).select_related("category").order_by("name")
    return Response([schemas.product_data(product) for product in products])


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def vendor_listings(request):
    vendor = approved_vendor(request)
    if request.method == "GET":
        listings = LISTINGS.filter(vendor=vendor, active=True).order_by("id")
        return Response([schemas.listing_data(listing, request.user.id) for listing in listings])
    data = read(schemas.ListingCreate, request.data)
    with transaction.atomic():
        if "product" in data:
            info = data["product"]
            slug = f"{slugify(info['name'])[:120] or 'product'}-{uuid4().hex[:12]}"
            product = Product.objects.create(owner=request.user, slug=slug, **info)
        else:
            product = get_object_or_404(Product, pk=data["product_id"], active=True, owner__isnull=True)
        listing, created = Listing.objects.get_or_create(
            product=product, vendor=vendor, defaults={"price": data["price"]},
        )
        if not created:
            listing = Listing.objects.select_for_update().get(pk=listing.pk)
            if listing.active:
                raise Conflict("This product is already listed. Edit the existing listing.")
            listing.active, listing.price = True, data["price"]
            listing.save(update_fields=["active", "price"])
        Inventory.objects.update_or_create(listing=listing, defaults={"stock": data["stock"]})
    return Response(schemas.listing_data(LISTINGS.get(pk=listing.pk), request.user.id), status=201)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def vendor_listing(request, pk):
    vendor = approved_vendor(request)
    with transaction.atomic():
        listing = get_object_or_404(Listing.objects.select_for_update(), pk=pk, vendor=vendor, active=True)
        if request.method == "DELETE":
            listing.active = False
            listing.save(update_fields=["active"])
            return Response(status=204)
        data = read(schemas.ListingEdit, request.data, partial=True)
        if "product" in data:
            product = listing.product
            if product.owner_id != request.user.id:
                raise PermissionDenied("Shared catalog details are managed by an administrator.")
            for field, value in data["product"].items():
                setattr(product, field, value)
            product.save(update_fields=list(data["product"]))
        if "price" in data:
            listing.price = data["price"]
            listing.save(update_fields=["price"])
        if "stock" in data:
            Inventory.objects.filter(listing=listing).update(stock=data["stock"])
    return Response(schemas.listing_data(LISTINGS.get(pk=listing.pk), request.user.id))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def vendor_orders(request):
    vendor = approved_vendor(request)
    groups = VendorOrder.objects.filter(vendor=vendor).select_related("order").prefetch_related("items").order_by("-order__created_at")
    return Response([{
        **schemas.group_data(group), "recipient": group.order.recipient, "pin": group.order.pin,
        "address": group.order.address, "created_at": group.order.created_at,
    } for group in groups])


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def vendor_order_status(request, pk):
    vendor = approved_vendor(request)
    data = read(schemas.StatusUpdate, request.data)
    with transaction.atomic():
        group = get_object_or_404(VendorOrder.objects.select_for_update(), pk=pk, vendor=vendor)
        steps = VendorOrder.Status.values
        if data["status"] != group.status:
            if steps.index(data["status"]) != steps.index(group.status) + 1:
                raise ValidationError({"status": "Select the next order status."})
            group.status = data["status"]
            group.save(update_fields=["status"])
    return Response(schemas.group_data(group))
