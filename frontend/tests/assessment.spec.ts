import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, name: string) {
  await page.goto("/account");
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

async function signOut(page: Page) {
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
}

test("comparison searches, identifies the cheapest offer, sorts and filters by price", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/compare");
  await expect(page.getByRole("heading", { name: "One basket. Better prices." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Amul Milk", exact: true })).toBeVisible();
  await expect(page.locator('img[src="/groceries/hero.webp"]')).toHaveJSProperty("complete", true);
  expect(await page.locator('img[src="/groceries/hero.webp"]').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("textbox", { name: "Search groceries" }).fill("Amul Milk");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const milk = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Amul Milk" }) });
  await expect(milk.locator(".offer-row.best")).toContainText("Zepto");
  await expect(milk.locator(".offer-row.best")).toContainText("₹32");
  await expect(milk.locator("time")).toHaveCount(3);
  await page.getByRole("button", { name: "Price filter" }).click();
  await page.getByLabel("Maximum (₹)").fill("31");
  await page.getByRole("button", { name: "Apply price filter" }).click();
  await expect(page.getByRole("heading", { name: "No matching offers" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("price_asc");
  await expect(page.getByRole("article").first()).toContainText("Maggi Masala Noodles");
  await page.getByRole("button", { name: "Reload prices" }).click();
  await expect(page.getByRole("article").first()).toContainText("Maggi Masala Noodles");
  await page.getByRole("button", { name: /Delivery PIN/ }).click();
  await page.getByRole("textbox", { name: "Delivery PIN" }).fill("110001");
  await page.getByRole("button", { name: "Set PIN code" }).click();
  await expect(page.getByRole("heading", { name: "No matching offers" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("mixed-vendor checkout and vendor fulfillment show up in customer history", async ({ page }) => {
  await signIn(page, "Shopper");
  await page.getByRole("link", { name: "Marketplace", exact: true }).click();
  await page.getByRole("link", { name: /Amul Milk/ }).click();
  await expect(page.getByRole("heading", { name: "Amul Milk" })).toBeVisible();
  await page.getByRole("button", { name: "Add Amul Milk to cart" }).click();
  await page.getByRole("link", { name: "Marketplace", exact: true }).first().click();
  await page.getByRole("button", { name: "Pantry staples", exact: true }).click();
  await page.getByRole("button", { name: "Add Tata Salt to cart" }).click();
  await page.getByRole("link", { name: "Cart, 2 items" }).click();
  await page.getByRole("textbox", { name: "Delivery address" }).fill("15 Demo Lane, Bengaluru");
  const checkoutResponse = page.waitForResponse(response => response.url().endsWith("/api/checkout/") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Place demo order" }).click();
  const response = await checkoutResponse;
  expect(response.status()).toBe(201);
  const order = await response.json();
  const orderNumber = String(order.id).slice(0, 8);
  await expect(page.getByRole("status").filter({ hasText: "Demo order placed." })).toBeVisible();
  const customerOrder = page.getByRole("article").filter({ has: page.getByRole("heading", { name: `Order #${orderNumber}` }) });
  await expect(customerOrder).toContainText("Greenleaf Grocers");
  await expect(customerOrder).toContainText("The Pantry Co.");
  await expect(customerOrder).toContainText("₹62");

  await signOut(page);
  await signIn(page, "Greenleaf Grocers");
  await page.getByRole("link", { name: "Vendor desk" }).first().click();
  await page.getByRole("button", { name: "Customer orders" }).click();
  const vendorOrder = page.getByRole("article").filter({ has: page.getByRole("heading", { name: `Order #${orderNumber}` }) });
  await expect(vendorOrder).toContainText("Amul Milk");
  await expect(vendorOrder.getByText("Tata Salt")).toHaveCount(0);
  await vendorOrder.getByRole("button", { name: "Mark processing" }).click();
  await expect(vendorOrder.getByText("Processing", { exact: true })).toBeVisible();

  await signOut(page);
  await signIn(page, "Shopper");
  await page.goto("/orders");
  await expect(customerOrder.getByText("Processing", { exact: true })).toBeVisible();
  await expect(customerOrder.getByText("Placed", { exact: true })).toBeVisible();
});

test("a new vendor applies, gets approved, and manages a listing", async ({ page }) => {
  const suffix = Date.now().toString(36);
  const store = `Orchard ${suffix}`;
  await page.goto("/vendor");
  await page.getByRole("link", { name: "Register as a vendor" }).click();
  await page.getByLabel("Your name").fill("Demo Grower");
  await page.getByLabel("Store name").fill(store);
  await page.getByLabel("Username").fill(`grower-${suffix}`);
  await page.getByLabel("Password").fill("UniqueGrower2026!");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("heading", { name: "Application pending" })).toBeVisible();
  await signOut(page);

  await signIn(page, "Administrator");
  await page.getByRole("link", { name: "Django administration" }).click();
  await page.getByRole("link", { name: "Vendors", exact: true }).click();
  await page.getByRole("link", { name: store, exact: true }).click();
  await page.getByLabel("Status").selectOption("approved");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("was changed successfully", { exact: false })).toBeVisible();
  await signOut(page);

  await page.getByLabel("Username").fill(`grower-${suffix}`);
  await page.getByLabel("Password").fill("UniqueGrower2026!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Vendor desk" }).first().click();
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  await page.getByLabel("Product name").fill("Dragon Fruit");
  await page.getByLabel("Pack size").fill("1 pc");
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption({ label: "Fresh produce" });
  await page.getByLabel("Price (₹)").fill("89");
  await page.getByLabel("Stock quantity").fill("4");
  await page.getByRole("button", { name: "Save listing" }).click();
  await expect(page.getByRole("heading", { name: "Dragon Fruit" })).toBeVisible();
  await page.getByRole("button", { name: "Edit Dragon Fruit" }).click();
  await page.getByLabel("Stock quantity").fill("8");
  await page.getByRole("button", { name: "Save listing" }).click();
  await expect(page.getByText("1 pc · 8 in stock")).toBeVisible();
  await page.getByRole("button", { name: "Remove Dragon Fruit" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByRole("heading", { name: "No listings yet" })).toBeVisible();
});

test("comparison and marketplace fit narrow mobile viewports", async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const route of ["/compare", "/shop"]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: "Amul Milk", exact: true })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  }
});
