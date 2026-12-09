import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import StringIO
from threading import Barrier
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import close_old_connections, connection, connections
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from .feeds import approved_json_rows, import_rows, normalize_pack, saved_html_rows
from .fixtures import fixture_rows
from .models import Commission, ImportRun, Inventory, Listing, Order, Platform, ProductPrice, Vendor, VendorOrder
from .services import Conflict, place_order


def cart_payload(listings, **overrides):
    return {
        "idempotency_key": uuid.uuid4(),
        "recipient": "Test Shopper", "address": "15 Demo Lane", "pin": "560001",
        "items": [
            {"listing_id": listing.id, "quantity": 1, "unit_price": listing.price}
            for listing in listings
        ],
        **overrides,
    }


@override_settings(DEMO_MODE=True)
class AssessmentTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", stdout=StringIO())

    def setUp(self):
        self.api = APIClient()
        self.User = get_user_model()
        self.shopper = self.User.objects.get(username="shopper")
        self.greenleaf = self.User.objects.get(username="greenleaf")
        self.milk = Listing.objects.get(product__slug="amul-milk")
        self.salt = Listing.objects.get(product__slug="tata-salt")

    def test_compare_search_pin_sort_filters_and_latest_availability(self):
        response = self.api.get("/api/compare/", {"q": "amul milk", "pin": "560001"}).json()
        self.assertEqual(response[0]["best_price"], 3200)
        self.assertEqual(len(response[0]["offers"]), 3)
        self.assertEqual(response[0]["offers"][0]["source"], "fixture")
        self.assertEqual(self.api.get("/api/compare/", {"pin": "110001"}).json(), [])
        self.assertEqual(self.api.get("/api/compare/", {"q": "milk", "max_price": 3100}).json(), [])
        ordered = self.api.get("/api/compare/", {"sort": "price_desc", "category": "pantry"}).json()
        self.assertEqual([item["best_price"] for item in ordered], [25900, 14500, 12500, 2600])
        self.assertEqual(self.api.get("/api/compare/", {"min_price": 500, "max_price": 100}).status_code, 400)

        platform = Platform.objects.get(slug="zepto")
        now = timezone.now()
        recent = next(fixture_rows("zepto", now))
        import_rows(platform, [{**recent, "available": False}], "fixture")
        self.assertEqual(self.api.get("/api/compare/", {"q": "milk"}).json()[0]["best_price"], 3400)

    def test_refresh_replay_preserves_rows_and_failed_refresh_is_recorded(self):
        platform = Platform.objects.get(slug="blinkit")
        row = next(fixture_rows("blinkit"))
        before = ProductPrice.objects.count()
        self.assertEqual(import_rows(platform, [row], "fixture").imported, 0)
        self.assertEqual(ProductPrice.objects.count(), before)
        with self.assertRaises(ValidationError):
            import_rows(platform, [{**row, "price": -1}], "fixture")
        self.assertEqual(ProductPrice.objects.count(), before)
        self.assertFalse(ImportRun.objects.latest("id").succeeded)

    def test_summary_requests_defer_product_descriptions(self):
        comparison = self.api.get("/api/compare/", {"q": "Amul Milk", "summary": 1}).json()[0]
        summary = self.api.get("/api/products/", {"q": "Amul Milk", "summary": 1}).json()[0]
        product_url = f"/api/products/{summary['id']}/"
        self.assertEqual(comparison["id"], summary["product"]["id"])
        self.assertNotIn("description", comparison)
        self.assertNotIn("description", summary["product"])
        self.assertNotIn("description", self.api.get(product_url, {"summary": 1}).json()["product"])
        self.assertTrue(self.api.get(product_url).json()["product"]["description"])
        self.assertIn("description", self.api.get("/api/products/").json()[0]["product"])
        self.assertIn("description", self.api.get("/api/compare/").json()[0])

    def test_pack_normalization_and_approved_snapshot_priority(self):
        self.assertEqual(normalize_pack("0.5 L"), normalize_pack("500 ml"))
        self.assertNotEqual(normalize_pack("0.5 L"), normalize_pack("5 L"))
        platform = Platform.objects.get(slug="blinkit")
        today = timezone.now() - timedelta(hours=1)
        milk = next(fixture_rows("blinkit", today))
        approved = {**milk, "sku": "authorized-milk", "pack": "0.5 L", "price": 3000}
        unmatched = {**approved, "sku": "large-pack", "pack": "5 L"}
        run = import_rows(platform, [approved, unmatched], "approved")
        self.assertEqual((run.imported, run.unmatched), (1, 1))
        result = self.api.get("/api/compare/", {"q": "milk"}).json()[0]
        self.assertEqual(result["best_price"], 3000)
        self.assertTrue(result["offers"][0]["stale"])
        self.assertEqual(result["offers"][0]["source"], "approved")

    @patch("market.feeds.requests.Session")
    def test_approved_feed_pagination_rate_limit_and_saved_html(self, factory):
        first = Mock(status_code=200)
        first.json.return_value = {"items": [{"sku": "one"}], "next": "/next"}
        second = Mock(status_code=200)
        second.json.return_value = {"items": [{"sku": "two"}], "next": None}
        session = factory.return_value.__enter__.return_value
        session.get.side_effect = [first, second]
        self.assertEqual(list(approved_json_rows("https://supplier.example/catalog")), [{"sku": "one"}, {"sku": "two"}])
        self.assertEqual(session.get.call_args.args[0], "https://supplier.example/next")
        limited = Mock(status_code=429, headers={"Retry-After": "120"})
        session.get.side_effect = [limited]
        with self.assertRaisesMessage(ValueError, "Retry after 120"):
            list(approved_json_rows("https://supplier.example/catalog"))
        parsed = list(saved_html_rows('<article data-offer data-sku="milk" data-eta-minutes="8"></article>'))
        self.assertEqual(parsed, [{"sku": "milk", "eta_minutes": "8"}])

    def test_authentication_requires_csrf_and_supports_session_rotation(self):
        client = APIClient(enforce_csrf_checks=True)
        credentials = {"username": "shopper", "password": "BasketwiseDemo2026!"}
        self.assertEqual(client.post("/api/auth/login/", credentials, format="json").status_code, 403)
        token = client.get("/api/auth/session/").json()["csrf"]
        response = client.post("/api/auth/login/", credentials, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["username"], "shopper")
        self.assertEqual(client.post("/api/auth/logout/", format="json", HTTP_X_CSRFTOKEN=response.json()["csrf"]).status_code, 200)

    def test_vendor_registration_approval_and_scoped_product_management(self):
        self.api = APIClient(enforce_csrf_checks=True)
        response = self.api.post("/api/auth/register/", {
            "username": "test-vendor", "name": "New Vendor", "password": "A-unique-dev-pass42!",
            "store": "New Test Store",
        }, format="json")
        self.assertEqual(response.status_code, 403)  # The registration route requires a CSRF token.
        token = self.api.get("/api/auth/session/").json()["csrf"]
        response = self.api.post("/api/auth/register/", {
            "username": "test-vendor", "name": "New Vendor", "password": "A-unique-dev-pass42!",
            "store": "New Test Store",
        }, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["user"]["vendor"]["status"], "pending")
        self.api.credentials(HTTP_X_CSRFTOKEN=response.json()["csrf"])
        self.assertEqual(self.api.get("/api/vendor/listings/").status_code, 403)
        vendor = Vendor.objects.get(name="New Test Store")
        admin = APIClient()
        admin.force_authenticate(self.User.objects.create_user("catalog-staff", is_staff=True))
        decision = admin.patch(f"/api/admin/vendors/{vendor.id}/", {"status": "approved"}, format="json")
        self.assertEqual(decision.status_code, 200)
        self.assertEqual(decision.json()["status"], "approved")
        category = self.milk.product.category_id
        created = self.api.post("/api/vendor/listings/", {
            "product": {"name": "Organic Oats", "pack": "400 g", "category": category},
            "price": 11000, "stock": 10,
        }, format="json")
        self.assertEqual(created.status_code, 201)
        listing = created.json()["id"]
        self.assertEqual(self.api.patch(f"/api/vendor/listings/{self.milk.id}/", {"stock": 0}, format="json").status_code, 404)
        changed = self.api.patch(f"/api/vendor/listings/{listing}/", {"product": {"name": "Rolled Oats"}, "stock": 4}, format="json")
        self.assertEqual(changed.json()["product"]["name"], "Rolled Oats")
        self.assertEqual(changed.json()["stock"], 4)
        self.assertEqual(self.api.delete(f"/api/vendor/listings/{listing}/").status_code, 204)
        self.assertEqual(self.api.get(f"/api/products/{listing}/").status_code, 404)

    def test_custom_admin_restricts_access_and_records_vendor_decisions(self):
        vendor = Vendor.objects.get(owner__username="morning")
        path = f"/api/admin/vendors/{vendor.id}/"
        self.assertEqual(self.api.get("/api/admin/vendors/").status_code, 403)
        for user in (self.shopper, self.greenleaf):
            self.api.force_authenticate(user)
            for collection in ("vendors", "products", "categories"):
                self.assertEqual(self.api.get(f"/api/admin/{collection}/").status_code, 403)
            self.assertEqual(self.api.patch(path, {"status": "approved"}, format="json").status_code, 403)
            self.assertEqual(self.api.post("/api/admin/categories/", {"name": "Forbidden"}, format="json").status_code, 403)

        staff = self.User.objects.create_user("reviewer", is_staff=True)
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(staff)
        self.assertEqual(client.patch(path, {"status": "rejected"}, format="json").status_code, 403)
        client.credentials(HTTP_X_CSRFTOKEN=client.get("/api/auth/session/").json()["csrf"])
        self.assertEqual(len(client.get("/api/admin/vendors/").json()), Vendor.objects.count())
        self.assertEqual(client.patch(path, {"status": "rejected"}, format="json").json()["status"], "rejected")
        self.assertEqual(client.patch(path, {"status": "rejected"}, format="json").status_code, 200)
        self.assertEqual(client.patch(path, {"status": "approved"}, format="json").status_code, 409)
        self.api.force_authenticate(self.User.objects.get(pk=vendor.owner_id))
        self.assertEqual(self.api.get("/api/auth/session/").json()["user"]["vendor"]["status"], "rejected")
        self.assertEqual(self.api.get("/api/vendor/listings/").status_code, 403)

    def test_custom_admin_catalog_management_preserves_existing_listings(self):
        self.api.force_authenticate(self.User.objects.create_user("catalog-manager", is_staff=True))
        category = self.api.post("/api/admin/categories/", {"name": "Seasonal"}, format="json")
        self.assertEqual(category.status_code, 201)
        category_id = category.json()["id"]
        category_path = f"/api/admin/categories/{category_id}/"
        renamed = self.api.patch(category_path, {"name": "Seasonal specials"}, format="json")
        self.assertEqual(renamed.json()["slug"], "seasonal")
        product = self.api.post("/api/admin/products/", {
            "name": "Mulberries", "pack": "250 g", "category": category_id, "barcode": "",
        }, format="json")
        self.assertEqual(product.status_code, 201)
        self.assertIsNone(product.json()["barcode"])
        self.assertEqual(self.api.delete(category_path).status_code, 409)
        product_path = f"/api/admin/products/{product.json()['id']}/"
        self.assertEqual(self.api.patch(product_path, {"category": self.milk.product.category_id}, format="json").status_code, 200)
        self.assertEqual(self.api.delete(category_path).status_code, 204)

        milk_path = f"/api/admin/products/{self.milk.product_id}/"
        edited = self.api.patch(milk_path, {"name": "Amul Milk", "image": self.milk.product.image}, format="json")
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(self.api.patch(milk_path, {"active": False}, format="json").status_code, 200)
        self.assertEqual(self.api.get(f"/api/products/{self.milk.id}/").status_code, 404)
        self.assertEqual(self.api.get("/api/compare/", {"q": "amul milk"}).json(), [])
        self.assertEqual(self.api.patch(milk_path, {"active": True}, format="json").status_code, 200)
        self.assertEqual(self.api.get(f"/api/products/{self.milk.id}/").status_code, 200)

    def test_checkout_split_idempotency_commission_and_order_permissions(self):
        self.api.force_authenticate(self.shopper)
        payload = cart_payload([self.milk, self.salt])
        first = self.api.post("/api/checkout/", payload, format="json")
        self.assertEqual(first.status_code, 201)
        result = first.json()
        self.assertEqual(result["total"], 6200)
        self.assertEqual(len(result["groups"]), 2)
        second = self.api.post("/api/checkout/", payload, format="json")
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json()["id"], result["id"])
        self.assertEqual(self.api.post("/api/checkout/", {**payload, "pin": "560002"}, format="json").status_code, 409)
        self.assertEqual(Inventory.objects.get(listing=self.milk).stock, 19)
        self.assertEqual(Order.objects.count(), 1)
        self.assertEqual(sum(Commission.objects.values_list("amount", flat=True)), 620)
        self.api.force_authenticate(self.greenleaf)
        self.assertEqual(self.api.get("/api/orders/").json(), [])
        groups = self.api.get("/api/vendor/orders/").json()
        self.assertEqual(len(groups), 1)
        group = groups[0]["id"]
        other = VendorOrder.objects.exclude(id=group).get().id
        self.assertEqual(self.api.patch(f"/api/vendor/orders/{other}/status/", {"status": "processing"}, format="json").status_code, 404)
        self.assertEqual(self.api.patch(f"/api/vendor/orders/{group}/status/", {"status": "delivered"}, format="json").status_code, 400)
        self.assertEqual(self.api.patch(f"/api/vendor/orders/{group}/status/", {"status": "processing"}, format="json").status_code, 200)
        self.api.force_authenticate(self.shopper)
        self.assertIn("processing", [row["status"] for row in self.api.get("/api/orders/").json()[0]["groups"]])

    def test_stale_price_or_stock_aborts_the_entire_order(self):
        self.api.force_authenticate(self.shopper)
        payload = cart_payload([self.milk, self.salt])
        Listing.objects.filter(pk=self.salt.pk).update(price=self.salt.price + 100)
        self.assertEqual(self.api.post("/api/checkout/", payload, format="json").status_code, 409)
        self.salt.refresh_from_db()
        Inventory.objects.filter(listing=self.salt).update(stock=0)
        self.assertEqual(self.api.post("/api/checkout/", cart_payload([self.milk, self.salt]), format="json").status_code, 409)
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(Inventory.objects.get(listing=self.milk).stock, 20)


@override_settings(DEMO_MODE=True)
class PostgreSQLCheckoutTest(TransactionTestCase):
    def test_two_parallel_checkouts_compete_for_one_item(self):
        if connection.vendor != "postgresql":
            self.skipTest("Run against PostgreSQL to verify row-level locking.")
        call_command("seed_demo", stdout=StringIO())
        listing = Listing.objects.get(product__slug="amul-milk")
        Inventory.objects.filter(listing=listing).update(stock=1)
        User = get_user_model()
        buyers = [User.objects.get(username="shopper"), User.objects.create_user("other-buyer")]
        barrier = Barrier(2)

        def buy(user):
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                place_order(user, cart_payload([listing]))
                return "created"
            except Conflict:
                return "conflict"
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertCountEqual(list(pool.map(buy, buyers)), ["created", "conflict"])
        self.assertEqual(Order.objects.count(), 1)
        self.assertEqual(Inventory.objects.get(listing=listing).stock, 0)
