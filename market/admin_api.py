from uuid import uuid4

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db import IntegrityError, transaction
from django.db.models import Case, Count, Value, When
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import Category, Product, Vendor
from .serializers import product_data
from .services import Conflict
from .views import read


class VendorDecision(serializers.Serializer):
    status = serializers.ChoiceField(choices=[Vendor.Status.APPROVED, Vendor.Status.REJECTED])


class CategoryInput(serializers.Serializer):
    name = serializers.CharField(max_length=80)


class CatalogProductInput(serializers.ModelSerializer):
    image = serializers.CharField(max_length=500, required=False, allow_blank=True)

    class Meta:
        model = Product
        fields = ("name", "brand", "variant", "pack", "barcode", "category", "description", "image", "active")

    def validate_barcode(self, value):
        return value or None

    def validate_image(self, value):
        if not value:
            return value
        if value.startswith("/groceries/"):
            filename = value.removeprefix("/groceries/")
            base, _, extension = filename.rpartition(".")
            if base and base.replace("-", "").replace("_", "").isalnum() and extension in {"webp", "png", "jpg", "jpeg"}:
                return value
        try:
            URLValidator(schemes=["https"])(value)
        except DjangoValidationError as error:
            raise serializers.ValidationError("Enter an HTTPS image URL or a local grocery image.") from error
        return value


def vendor_data(vendor):
    return {
        "id": vendor.id, "name": vendor.name, "status": vendor.status, "created_at": vendor.created_at,
        "owner": vendor.owner.first_name or vendor.owner.username, "username": vendor.owner.username,
    }


def category_data(category):
    return {"id": category.id, "name": category.name, "slug": category.slug, "product_count": category.product_count}


def catalog_product_data(product):
    return {**product_data(product), "active": product.active, "barcode": product.barcode, "variant": product.variant}


@api_view(["GET"])
@permission_classes([IsAdminUser])
def vendors(request):
    records = Vendor.objects.select_related("owner").order_by(
        Case(When(status=Vendor.Status.PENDING, then=Value(0)), default=Value(1)),
        "-created_at", "-id",
    )
    return Response([vendor_data(vendor) for vendor in records])


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
def vendor_decision(request, pk):
    status = read(VendorDecision, request.data)["status"]
    with transaction.atomic():
        vendor = get_object_or_404(Vendor.objects.select_for_update(), pk=pk)
        if vendor.status != status:
            if vendor.status != Vendor.Status.PENDING:
                raise Conflict("This application has already been reviewed.")
            vendor.status = status
            vendor.save(update_fields=["status"])
    return Response(vendor_data(vendor))


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def products(request):
    if request.method == "GET":
        records = Product.objects.select_related("category").order_by("name", "id")
        return Response([catalog_product_data(product) for product in records])
    parser = CatalogProductInput(data=request.data)
    parser.is_valid(raise_exception=True)
    slug = f"{slugify(parser.validated_data['name'])[:120] or 'product'}-{uuid4().hex[:12]}"
    try:
        with transaction.atomic():
            product = parser.save(slug=slug)
    except IntegrityError as error:
        raise Conflict("The barcode is already in use or the category changed. Reload and try again.") from error
    return Response(catalog_product_data(product), status=201)


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
def product_detail(request, pk):
    try:
        with transaction.atomic():
            product = get_object_or_404(Product.objects.select_for_update(), pk=pk)
            parser = CatalogProductInput(product, data=request.data, partial=True)
            parser.is_valid(raise_exception=True)
            product = parser.save()
    except IntegrityError as error:
        raise Conflict("The barcode is already in use or the category changed. Reload and try again.") from error
    return Response(catalog_product_data(product))


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def categories(request):
    if request.method == "GET":
        return Response([category_data(category) for category in Category.objects.annotate(product_count=Count("product"))])
    name = read(CategoryInput, request.data)["name"]
    if Category.objects.filter(name__iexact=name).exists():
        raise Conflict("A category with this name already exists.")
    slug = slugify(name)[:50].rstrip("-_") or f"category-{uuid4().hex[:12]}"
    try:
        with transaction.atomic():
            category = Category.objects.create(name=name, slug=slug)
    except IntegrityError as error:
        raise Conflict("A category with a similar name already exists.") from error
    category.product_count = 0
    return Response(category_data(category), status=201)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAdminUser])
def category_detail(request, pk):
    try:
        with transaction.atomic():
            category = get_object_or_404(Category.objects.select_for_update(), pk=pk)
            if request.method == "DELETE":
                category.delete()
                return Response(status=204)
            name = read(CategoryInput, request.data)["name"]
            if Category.objects.filter(name__iexact=name).exclude(pk=pk).exists():
                raise Conflict("A category with this name already exists.")
            category.name = name
            category.save(update_fields=["name"])
            category.product_count = category.product_set.count()
    except (ProtectedError, IntegrityError) as error:
        raise Conflict("Move the products to another category before deleting this category.") from error
    return Response(category_data(category))
