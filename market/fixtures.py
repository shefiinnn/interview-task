from datetime import timedelta

from django.utils import timezone

PIN = "560001"
PLATFORMS = {"blinkit": "Blinkit", "zepto": "Zepto", "instamart": "Instamart"}
CATEGORIES = {
    "dairy": "Dairy & eggs",
    "pantry": "Pantry staples",
    "snacks": "Snacks",
    "produce": "Fresh produce",
}

# Slug, name, brand, pack, category, description.
PRODUCTS = [
    ("amul-milk", "Amul Milk", "Amul", "500 ml", "dairy", "A small pack of milk for chai, cereal, or cooking."),
    ("tata-salt", "Tata Salt", "Tata", "1 kg", "pantry", "Iodised table salt for everyday cooking."),
    ("aashirvaad-atta", "Aashirvaad Atta", "Aashirvaad", "5 kg", "pantry", "Whole wheat atta for rotis and parathas."),
    ("fortune-oil", "Fortune Sunflower Oil", "Fortune", "1 L", "pantry", "Refined sunflower oil for everyday cooking."),
    ("maggi-noodles", "Maggi Masala Noodles", "Maggi", "70 g", "snacks", "Instant noodles with a masala seasoning sachet."),
    ("farm-eggs", "Farm Fresh Eggs", "", "6 pcs", "dairy", "Six brown eggs in a recyclable carton."),
    ("bananas", "Robusta Bananas", "", "6 pcs", "produce", "A bunch of six bananas for snacks and smoothies."),
    ("plain-curd", "Plain Curd", "", "400 g", "dairy", "Set curd for breakfast bowls, raita, or marinades."),
    ("basmati-rice", "Basmati Rice", "", "1 kg", "pantry", "Aromatic long-grain basmati rice."),
]

# Blinkit, Zepto, Instamart and optional MRP, in rupees. The third provider is synthetic.
PRICES = [
    (34, 32, 35, 36), (28, 26, 29, 30), (265, 259, 272, 299),
    (145, 149, 155, 165), (14, 15, 16, None), (71, 69, 74, 84),
    (49, 51, 45, 56), (49, 47, 52, 55), (129, 135, 125, 149),
]


def fixture_rows(platform, observed_at=None):
    provider_index = list(PLATFORMS).index(platform)
    observed_at = observed_at or timezone.now().replace(second=0, microsecond=0)
    for index, (slug, name, brand, pack, _category, _description) in enumerate(PRODUCTS):
        values = PRICES[index]
        yield {
            "sku": slug, "name": name, "brand": brand, "pack": pack, "pin": PIN,
            "price": values[provider_index] * 100,
            "mrp": values[3] * 100 if values[3] else None,
            "available": (index, provider_index) not in {(3, 2), (6, 1)},
            "eta_minutes": [11, 8, 16][provider_index],
            "observed_at": (observed_at - timedelta(minutes=provider_index * 2)).isoformat(),
        }
