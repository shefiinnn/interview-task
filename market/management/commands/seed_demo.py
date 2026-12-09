import os

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from market.fixtures import CATEGORIES, PLATFORMS, PRICES, PRODUCTS
from market.models import Category, Inventory, Listing, Platform, Product, Vendor


class Command(BaseCommand):
    help = "Create the Basketwise sample catalog, role accounts, and comparison prices."

    def handle(self, **options):
        if not settings.DEMO_MODE:
            raise CommandError("Demo mode must be enabled to seed sample data.")
        with transaction.atomic():
            self.seed()
        call_command("refresh_prices", stdout=self.stdout)
        self.stdout.write(self.style.SUCCESS("Basketwise demo data is ready."))

    def seed(self):
        User = get_user_model()
        accounts = [
            ("shopper", "Asha", "", None),
            ("greenleaf", "Leena", "Greenleaf Grocers", Vendor.Status.APPROVED),
            ("pantry", "Ravi", "The Pantry Co.", Vendor.Status.APPROVED),
            ("morning", "Maya", "Morning Market", Vendor.Status.PENDING),
            ("demo-admin", "Admin", "", None),
        ]
        vendors = []
        admin_password = os.getenv("BASKETWISE_ADMIN_PASSWORD")
        for username, name, store, status in accounts:
            user, created = User.objects.get_or_create(username=username, defaults={"first_name": name})
            admin = username == "demo-admin"
            if created or (admin and admin_password and not user.has_usable_password()):
                password = "BasketwiseDemo2026!" if settings.DEMO_ACCOUNTS else admin_password if admin else None
                user.set_password(password)
                user.is_staff = admin
                user.save()
            if store:
                vendor, _ = Vendor.objects.get_or_create(owner=user, defaults={"name": store, "status": status})
                if status == Vendor.Status.APPROVED:
                    vendors.append(vendor)
        categories = {
            slug: Category.objects.get_or_create(slug=slug, defaults={"name": name})[0]
            for slug, name in CATEGORIES.items()
        }
        for slug, name in PLATFORMS.items():
            Platform.objects.get_or_create(slug=slug, defaults={"name": name})
        for index, (slug, name, brand, pack, category, description) in enumerate(PRODUCTS):
            product, _ = Product.objects.get_or_create(slug=slug, defaults={
                "name": name, "brand": brand, "pack": pack, "category": categories[category],
                "description": description, "image": f"/groceries/{slug}.webp",
            })
            listing, _ = Listing.objects.get_or_create(
                vendor=vendors[index % 2], product=product, defaults={"price": PRICES[index][0] * 100},
            )
            Inventory.objects.get_or_create(listing=listing, defaults={"stock": 20 + index})
