from django.contrib.auth import get_user_model, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Product, VendorOrder

PIN_PATTERN = r"\A[1-9][0-9]{5}\Z"


class Credentials(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class Registration(Credentials):
    name = serializers.CharField(max_length=80)
    store = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")

    def validate_username(self, value):
        field = get_user_model()._meta.get_field("username")
        try:
            field.run_validators(value)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages) from error
        return value

    def validate(self, attrs):
        user = get_user_model()(username=attrs["username"], first_name=attrs["name"])
        try:
            password_validation.validate_password(attrs["password"], user)
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": error.messages}) from error
        return attrs


class VendorApplication(serializers.Serializer):
    store = serializers.CharField(max_length=100)


class SummaryOptions(serializers.Serializer):
    summary = serializers.BooleanField(default=False)


class CompareFilters(SummaryOptions):
    q = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    pin = serializers.RegexField(PIN_PATTERN, default="560001")
    category = serializers.SlugField(required=False, allow_blank=True, default="")
    min_price = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False)
    max_price = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False)
    sort = serializers.ChoiceField(choices=["featured", "price_asc", "price_desc", "name"], default="featured")

    def validate(self, attrs):
        if attrs.get("min_price", 0) > attrs.get("max_price", 10_000_000):
            raise serializers.ValidationError("Minimum price must be less than or equal to maximum price.")
        return attrs


class CatalogFilters(SummaryOptions):
    q = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    category = serializers.SlugField(required=False, allow_blank=True, default="")


class ProductInput(serializers.ModelSerializer):
    image = serializers.URLField(max_length=500, required=False, allow_blank=True)

    class Meta:
        model = Product
        fields = ("name", "brand", "pack", "category", "description", "image")

    def validate_image(self, value):
        if value and not value.lower().startswith("https://"):
            raise serializers.ValidationError("Image URL must start with https://.")
        return value


class ListingCreate(serializers.Serializer):
    product_id = serializers.IntegerField(min_value=1, required=False)
    product = ProductInput(required=False)
    price = serializers.IntegerField(min_value=0, max_value=10_000_000)
    stock = serializers.IntegerField(min_value=0, max_value=100_000)

    def validate(self, attrs):
        if ("product_id" in attrs) == ("product" in attrs):
            raise serializers.ValidationError("Choose a catalog product or enter a new product.")
        return attrs


class ListingEdit(serializers.Serializer):
    product = ProductInput(required=False)
    price = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False)
    stock = serializers.IntegerField(min_value=0, max_value=100_000, required=False)


class CartLine(serializers.Serializer):
    listing_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=99)
    unit_price = serializers.IntegerField(min_value=0, max_value=10_000_000)


class Checkout(serializers.Serializer):
    idempotency_key = serializers.UUIDField()
    recipient = serializers.CharField(max_length=100)
    address = serializers.CharField(max_length=240)
    pin = serializers.RegexField(PIN_PATTERN)
    items = CartLine(many=True, allow_empty=False, max_length=30)

    def validate_items(self, value):
        if len({line["listing_id"] for line in value}) != len(value):
            raise serializers.ValidationError("Combine duplicate items before checking out.")
        return value


class StatusUpdate(serializers.Serializer):
    status = serializers.ChoiceField(choices=VendorOrder.Status.values)


def product_data(product, *, summary=False):
    data = {
        "id": product.id, "slug": product.slug, "name": product.name, "brand": product.brand,
        "pack": product.pack, "image": product.image,
        "category": product.category.name, "category_id": product.category_id,
    }
    if not summary:
        data["description"] = product.description
    return data


def listing_data(listing, owner_id=None, *, summary=False):
    return {
        "id": listing.id, "price": listing.price, "stock": listing.inventory.stock,
        "vendor": listing.vendor.name, "product": product_data(listing.product, summary=summary),
        "can_edit_product": owner_id is not None and listing.product.owner_id == owner_id,
    }


def group_data(group):
    return {
        "id": group.id, "order_id": group.order_id, "vendor": group.vendor_name,
        "subtotal": group.subtotal, "status": group.status,
        "items": [
            {"name": item.name, "pack": item.pack, "unit_price": item.unit_price, "quantity": item.quantity}
            for item in group.items.all()
        ],
    }


def order_data(order):
    return {
        "id": order.id, "total": order.total, "recipient": order.recipient,
        "address": order.address, "pin": order.pin, "created_at": order.created_at,
        "payment_status": order.payment.status,
        "groups": [group_data(group) for group in order.vendor_orders.all()],
    }
