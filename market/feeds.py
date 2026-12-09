import re
import unicodedata
from decimal import Decimal
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from .models import ImportRun, PlatformProduct, Product, ProductPrice


class FeedRow(serializers.Serializer):
    sku = serializers.CharField(max_length=100)
    name = serializers.CharField(max_length=120)
    brand = serializers.CharField(max_length=80, allow_blank=True, default="")
    variant = serializers.CharField(max_length=80, allow_blank=True, default="")
    pack = serializers.CharField(max_length=40)
    barcode = serializers.CharField(max_length=32, allow_blank=True, default="")
    pin = serializers.RegexField(r"\A[1-9][0-9]{5}\Z")
    price = serializers.IntegerField(min_value=0, max_value=10_000_000)
    mrp = serializers.IntegerField(min_value=0, max_value=10_000_000, allow_null=True, default=None)
    available = serializers.BooleanField(allow_null=True, default=None)
    eta_minutes = serializers.IntegerField(min_value=1, max_value=1440, allow_null=True, default=None)
    image = serializers.URLField(max_length=500, allow_blank=True, default="")
    observed_at = serializers.DateTimeField()

    def validate_observed_at(self, value):
        if value > timezone.now():
            raise serializers.ValidationError("Observation cannot be in the future.")
        return value

    def validate_image(self, value):
        if value and urlsplit(value).scheme != "https":
            raise serializers.ValidationError("Feed images must use HTTPS.")
        return value


def normalize_text(value):
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFKC", value).casefold()))


def normalize_pack(pack):
    text = "".join(unicodedata.normalize("NFKC", pack).casefold().split())
    match = re.fullmatch(r"(\d+(?:\.\d+)?)(kg|g|l|ml|pcs)", text)
    if not match:
        return text
    amount, unit = match.groups()
    if unit in {"kg", "l"}:
        amount = Decimal(amount) * 1000
        unit = {"kg": "g", "l": "ml"}[unit]
    return f"{Decimal(amount).normalize():f}{unit}"


def identity(name, brand, variant, pack):
    return tuple(map(normalize_text, (name, brand, variant))) + (normalize_pack(pack),)


def import_rows(platform, rows, source):
    try:
        parser = FeedRow(data=list(rows), many=True)
        parser.is_valid(raise_exception=True)
        catalog = list(Product.objects.filter(active=True))
        by_barcode = {product.barcode: product for product in catalog if product.barcode}
        matches = {}
        for product in catalog:
            key = identity(product.name, product.brand, product.variant, product.pack)
            matches.setdefault(key, []).append(product)
        imported = 0
        unmatched = []
        with transaction.atomic():
            for row in parser.validated_data:
                mapping = PlatformProduct.objects.filter(platform=platform, external_sku=row["sku"]).first()
                if mapping is None:
                    candidates = matches.get(identity(row["name"], row["brand"], row["variant"], row["pack"]), [])
                    product = by_barcode.get(row["barcode"]) if row["barcode"] else None
                    if product is None and len(candidates) == 1:
                        product = candidates[0]
                    if product is None:
                        unmatched.append(row["sku"])
                        continue
                    mapping, _ = PlatformProduct.objects.get_or_create(
                        platform=platform, external_sku=row["sku"], defaults={"product": product},
                    )
                _, created = ProductPrice.objects.update_or_create(
                    platform_product=mapping, pin=row["pin"], observed_at=row["observed_at"], source=source,
                    defaults={key: row[key] for key in ("price", "mrp", "available", "eta_minutes", "image")},
                )
                imported += int(created)
            return ImportRun.objects.create(
                platform=platform, source=source, succeeded=True, imported=imported,
                unmatched=len(unmatched), detail=", ".join(unmatched)[:2000],
            )
    except (ValueError, OSError, requests.RequestException, serializers.ValidationError) as error:
        ImportRun.objects.create(platform=platform, source=source, succeeded=False, detail=str(error)[:2000])
        raise


def saved_html_rows(html):
    """Parse the documented, permitted snapshot format used in the ingestion demo."""
    soup = BeautifulSoup(html, "html.parser")
    for item in soup.select("[data-offer]"):
        row = {
            name.removeprefix("data-").replace("-", "_"): value
            for name, value in item.attrs.items() if name.startswith("data-")
        }
        row.pop("offer", None)
        yield row


def approved_json_rows(url, token=None):
    """Read a provider-authorized HTTPS JSON feed using its documented cursor links."""
    origin = urlsplit(url)
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.password:
        raise ValueError("The approved feed must use an HTTPS URL without embedded credentials.")
    seen = set()
    with requests.Session() as session:
        if token:
            session.headers["Authorization"] = f"Bearer {token}"
        while url:
            page = urlsplit(url)
            if (page.scheme, page.netloc) != (origin.scheme, origin.netloc):
                raise ValueError("Feed pagination must remain on the configured origin.")
            if url in seen or len(seen) >= 100:
                raise ValueError("Feed pagination exceeded the page limit or repeated a page.")
            seen.add(url)
            response = session.get(url, timeout=(5, 15), allow_redirects=False)
            if response.status_code == 429:
                delay = response.headers.get("Retry-After", "the provider's quota window")
                raise ValueError(f"Feed rate limited. Retry after {delay}.")
            response.raise_for_status()
            if response.status_code != 200:
                raise ValueError(f"Unexpected feed response status {response.status_code}.")
            payload = response.json()
            if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
                raise ValueError("Feed response must be a JSON object with an items array.")
            cursor = payload.get("next")
            if cursor is not None and not isinstance(cursor, str):
                raise ValueError("The next page must be a link or null.")
            yield from payload["items"]
            url = urljoin(url, cursor) if cursor else None
