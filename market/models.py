import uuid

from django.conf import settings
from django.db import models


class Category(models.Model):
    name = models.CharField(max_length=80)
    slug = models.SlugField(unique=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "categories"

    def __str__(self):
        return self.name


class Product(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT)
    slug = models.SlugField(max_length=160, unique=True)
    name = models.CharField(max_length=120)
    brand = models.CharField(max_length=80, blank=True)
    variant = models.CharField(max_length=80, blank=True)
    pack = models.CharField(max_length=40)
    barcode = models.CharField(max_length=32, blank=True, null=True, unique=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT)
    description = models.CharField(max_length=500, blank=True)
    image = models.CharField(max_length=500, blank=True)
    active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.name} · {self.pack}"


class Vendor(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="vendor")
    name = models.CharField(max_length=100, unique=True)
    status = models.CharField(max_length=10, choices=Status, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class Listing(models.Model):
    vendor = models.ForeignKey(Vendor, on_delete=models.PROTECT, related_name="listings")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="listings")
    price = models.PositiveIntegerField(help_text="Price in paise")
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["vendor", "product"], name="one_listing_per_vendor_product")]

    def __str__(self):
        return f"{self.product} / {self.vendor}"


class Inventory(models.Model):
    listing = models.OneToOneField(Listing, on_delete=models.CASCADE, related_name="inventory")
    stock = models.PositiveIntegerField(default=0)


class Platform(models.Model):
    slug = models.SlugField(unique=True)
    name = models.CharField(max_length=80)

    def __str__(self):
        return self.name


class PlatformProduct(models.Model):
    platform = models.ForeignKey(Platform, on_delete=models.PROTECT)
    external_sku = models.CharField(max_length=100)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="platform_products")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["platform", "external_sku"], name="unique_platform_sku")]


class ProductPrice(models.Model):
    platform_product = models.ForeignKey(PlatformProduct, on_delete=models.CASCADE, related_name="prices")
    pin = models.CharField(max_length=6)
    price = models.PositiveIntegerField()
    mrp = models.PositiveIntegerField(null=True, blank=True)
    available = models.BooleanField(null=True, blank=True)
    eta_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    image = models.CharField(max_length=500, blank=True)
    observed_at = models.DateTimeField()
    source = models.CharField(max_length=12, choices=[("fixture", "Fixture"), ("approved", "Approved feed")])

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=["platform_product", "pin", "observed_at", "source"], name="unique_price_observation",
        )]
        indexes = [models.Index(fields=["pin", "platform_product", "-observed_at"])]


class ImportRun(models.Model):
    platform = models.ForeignKey(Platform, on_delete=models.PROTECT)
    source = models.CharField(max_length=12)
    completed_at = models.DateTimeField(auto_now_add=True)
    succeeded = models.BooleanField()
    imported = models.PositiveIntegerField(default=0)
    unmatched = models.PositiveIntegerField(default=0)
    detail = models.TextField(blank=True)


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    recipient = models.CharField(max_length=100)
    address = models.CharField(max_length=240)
    pin = models.CharField(max_length=6)
    total = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    idempotency_key = models.UUIDField()
    request_hash = models.CharField(max_length=64)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["customer", "idempotency_key"], name="unique_checkout_key")]


class VendorOrder(models.Model):
    class Status(models.TextChoices):
        PLACED = "placed", "Placed"
        PROCESSING = "processing", "Processing"
        SHIPPED = "shipped", "Shipped"
        DELIVERED = "delivered", "Delivered"

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="vendor_orders")
    vendor = models.ForeignKey(Vendor, on_delete=models.PROTECT)
    vendor_name = models.CharField(max_length=100)
    subtotal = models.PositiveBigIntegerField()
    status = models.CharField(max_length=12, choices=Status, default=Status.PLACED)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["order", "vendor"], name="unique_order_vendor")]


class OrderItem(models.Model):
    vendor_order = models.ForeignKey(VendorOrder, on_delete=models.CASCADE, related_name="items")
    listing = models.ForeignKey(Listing, on_delete=models.PROTECT)
    name = models.CharField(max_length=120)
    pack = models.CharField(max_length=40)
    unit_price = models.PositiveIntegerField()
    quantity = models.PositiveIntegerField()


class Payment(models.Model):
    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="payment")
    amount = models.PositiveBigIntegerField()
    status = models.CharField(max_length=20, default="demo_confirmed")


class Commission(models.Model):
    vendor_order = models.OneToOneField(VendorOrder, on_delete=models.CASCADE, related_name="commission")
    rate_bps = models.PositiveSmallIntegerField()
    amount = models.PositiveBigIntegerField()
    net_payable = models.PositiveBigIntegerField()
    settlement_status = models.CharField(max_length=24, default="demo_pending")
