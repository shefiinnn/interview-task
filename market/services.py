import hashlib
import json
from collections import defaultdict
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Case, F, Q, Value, When, Window
from django.db.models.functions import RowNumber
from django.utils import timezone
from rest_framework.exceptions import APIException

from .models import Commission, Inventory, Listing, Order, OrderItem, Payment, ProductPrice, Vendor, VendorOrder
from .serializers import product_data


class Conflict(APIException):
    status_code = 409
    default_code = "conflict"


def comparison(filters):
    prefix = "platform_product__product"
    summary = filters.get("summary", False)
    rows = ProductPrice.objects.filter(pin=filters["pin"], **{f"{prefix}__active": True})
    if filters["category"]:
        rows = rows.filter(**{f"{prefix}__category__slug": filters["category"]})
    for word in filters["q"].split():
        rows = rows.filter(
            Q(**{f"{prefix}__name__icontains": word})
            | Q(**{f"{prefix}__brand__icontains": word})
            | Q(**{f"{prefix}__pack__icontains": word})
        )
    rows = rows.select_related(
        "platform_product__platform", prefix, f"{prefix}__category",
    ).annotate(latest=Window(
        expression=RowNumber(),
        partition_by=[F("platform_product__platform_id"), F("platform_product__product_id")],
        order_by=[
            Case(When(source="approved", then=Value(0)), default=Value(1)).asc(),
            F("observed_at").desc(), F("id").desc(),
        ],
    )).filter(latest=1).order_by("platform_product__product_id", "platform_product__platform_id")
    if summary:
        rows = rows.defer(f"{prefix}__description")

    products = {}
    cutoff = timezone.now() - timedelta(minutes=30)
    for row in rows:
        mapping = row.platform_product
        product = products.setdefault(
            mapping.product_id, {**product_data(mapping.product, summary=summary), "offers": []},
        )
        product["offers"].append({
            "platform": mapping.platform.name, "platform_slug": mapping.platform.slug,
            "price": row.price, "mrp": row.mrp, "available": row.available,
            "eta_minutes": row.eta_minutes, "observed_at": row.observed_at,
            "source": row.source, "stale": row.observed_at < cutoff, "image": row.image,
        })

    results = []
    for product in products.values():
        best = min((offer["price"] for offer in product["offers"] if offer["available"] is True), default=None)
        if "min_price" in filters and (best is None or best < filters["min_price"]):
            continue
        if "max_price" in filters and (best is None or best > filters["max_price"]):
            continue
        product["best_price"] = best
        product["offers"].sort(key=lambda offer: (
            offer["platform_slug"] not in {"blinkit", "zepto", "instamart"},
            {"blinkit": 0, "zepto": 1, "instamart": 2}.get(offer["platform_slug"], 3),
            offer["platform"],
        ))
        if not product["image"]:
            product["image"] = next((offer["image"] for offer in product["offers"] if offer["image"]), "")
        results.append(product)
    sort = filters["sort"]
    if sort in {"price_asc", "price_desc"}:
        direction = -1 if sort == "price_desc" else 1
        results.sort(key=lambda product: (
            product["best_price"] is None, direction * (product["best_price"] or 0), product["name"].casefold(),
        ))
    elif sort == "name":
        results.sort(key=lambda product: product["name"].casefold())
    return results


@transaction.atomic
def place_order(customer, data):
    lines = sorted(data["items"], key=lambda item: item["listing_id"])
    key = data["idempotency_key"]
    payload = {**data, "idempotency_key": str(key), "items": lines}
    request_hash = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()

    # Serialize retries for a customer and lock listings in ID order across buyers.
    get_user_model().objects.select_for_update().get(pk=customer.pk)
    existing = Order.objects.filter(customer=customer, idempotency_key=key).first()
    if existing:
        if existing.request_hash != request_hash:
            raise Conflict("This checkout key was already used for a different order.")
        return existing, False

    ids = [line["listing_id"] for line in lines]
    listings = {
        listing.id: listing for listing in Listing.objects.select_related("product", "vendor")
        .select_for_update(of=("self",)).filter(pk__in=ids).order_by("pk")
    }
    inventory = {
        entry.listing_id: entry for entry in Inventory.objects.select_for_update()
        .filter(listing_id__in=ids).order_by("listing_id")
    }
    groups = defaultdict(list)
    total = 0
    for line in lines:
        listing = listings.get(line["listing_id"])
        if not listing or not listing.active or not listing.product.active or listing.vendor.status != Vendor.Status.APPROVED:
            raise Conflict("An item is no longer sold. Review your cart before retrying.")
        if listing.price != line["unit_price"]:
            raise Conflict(f"The price of {listing.product.name} changed. Refresh your cart before retrying.")
        stock = inventory.get(listing.id)
        if not stock or stock.stock < line["quantity"]:
            raise Conflict(f"Only {stock.stock if stock else 0} of {listing.product.name} available. Update your cart.")
        stock.stock -= line["quantity"]
        groups[listing.vendor].append((listing, line["quantity"]))
        total += listing.price * line["quantity"]

    order = Order.objects.create(
        customer=customer, recipient=data["recipient"], address=data["address"], pin=data["pin"],
        total=total, idempotency_key=key, request_hash=request_hash,
    )
    for vendor, items in groups.items():
        subtotal = sum(listing.price * quantity for listing, quantity in items)
        group = VendorOrder.objects.create(order=order, vendor=vendor, vendor_name=vendor.name, subtotal=subtotal)
        OrderItem.objects.bulk_create([
            OrderItem(vendor_order=group, listing=listing, name=listing.product.name,
                      pack=listing.product.pack, unit_price=listing.price, quantity=quantity)
            for listing, quantity in items
        ])
        rate_bps = 1000
        fee = (subtotal * rate_bps + 5000) // 10000
        Commission.objects.create(vendor_order=group, rate_bps=rate_bps, amount=fee, net_payable=subtotal - fee)
    Inventory.objects.bulk_update(inventory.values(), ["stock"])
    Payment.objects.create(order=order, amount=total)
    return order, True
