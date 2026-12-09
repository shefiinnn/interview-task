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
  await expect(page.getByRole("heading", { name: "Compare prices" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Amul Milk", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Amul Milk" })).toHaveJSProperty("complete", true);
  expect(await page.getByRole("img", { name: "Amul Milk" }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("searchbox", { name: "Search groceries" }).fill("Amul Milk");
  await page.getByRole("button", { name: "Search", exact: true }).click();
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
  await page.getByRole("button", { name: "Use PIN 560001" }).click();
  await expect(page.getByRole("article").first()).toContainText("Maggi Masala Noodles");
  expect(errors).toEqual([]);
});

test("the shop defers offscreen images and shows placeholders until images and details load", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 480 });
  const imageGate = Promise.withResolvers<void>();
  const detailGate = Promise.withResolvers<void>();
  await page.route("**/groceries/basmati-rice.webp", async route => {
    await imageGate.promise;
    await route.continue();
  });
  await page.route(/\/api\/products\/\d+\/$/, async route => {
    await detailGate.promise;
    await route.continue();
  });
  const detailRequests: string[] = [];
  page.on("request", request => {
    if (/^\/api\/products\/\d+\/$/.test(new URL(request.url()).pathname)) detailRequests.push(request.url());
  });
  const summaryResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/products/" && url.searchParams.get("summary") === "1";
  });
  await page.goto("/shop");
  const catalog = await (await summaryResponse).json();
  expect(catalog[0].product).not.toHaveProperty("description");
  const rice = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Basmati Rice", exact: true }) });
  await expect(rice).toBeAttached();
  await expect(rice.getByRole("img")).toHaveCount(0);
  await expect(rice.locator(".image-skeleton")).toHaveCount(0);
  expect(detailRequests).toHaveLength(0);

  await rice.scrollIntoViewIfNeeded();
  const shimmer = rice.locator(".image-skeleton");
  await expect(shimmer).toBeVisible();
  expect(await shimmer.evaluate(el => getComputedStyle(el, "::after").animationName)).toBe("product-shimmer");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await shimmer.evaluate(el => getComputedStyle(el, "::after").animationName)).toBe("none");
  imageGate.resolve();
  await expect.poll(() => rice.getByRole("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(rice.getByRole("img")).toHaveCSS("opacity", "1");
  await expect(shimmer).toHaveCount(0);
  const detailResponse = page.waitForResponse(response => /^\/api\/products\/\d+\/$/.test(new URL(response.url()).pathname));
  await rice.getByRole("link").click();
  const detailSkeleton = page.getByRole("status").filter({ hasText: "Loading product…" });
  await expect(detailSkeleton).toBeVisible();
  detailGate.resolve();
  const detail = await (await detailResponse).json();
  await expect(detailSkeleton).toHaveCount(0);
  expect(detail.product.description).toBeTruthy();
  await expect(page.getByText(detail.product.description, { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Basmati Rice" })).toHaveAttribute("loading", "eager");
});

test("mixed-vendor checkout and vendor fulfillment show up in customer history", async ({ page }) => {
  await signIn(page, "Shopper");
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Shop", exact: true }).click();
  await page.getByRole("combobox", { name: "Product category" }).selectOption({ label: "Dairy & eggs" });
  await page.getByRole("link", { name: /Amul Milk/ }).click();
  await expect(page.getByRole("heading", { name: "Amul Milk" })).toBeVisible();
  await page.getByRole("button", { name: "Add Amul Milk to cart" }).click();
  await page.getByRole("link", { name: "Back to shop", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Product category" })).toHaveValue("dairy");
  await page.getByRole("combobox", { name: "Product category" }).selectOption({ label: "Pantry staples" });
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
  await page.getByLabel("Password", { exact: true }).fill("UniqueGrower2026!");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("heading", { name: "Application pending" })).toBeVisible();
  await signOut(page);

  await signIn(page, "Administrator");
  await page.getByRole("link", { name: "Open admin" }).click();
  await expect(page.getByRole("heading", { name: "Admin workspace" })).toBeVisible();
  const vendor = page.getByRole("article").filter({ has: page.getByRole("heading", { name: store, exact: true }) });
  await expect(vendor.getByText("Pending", { exact: true })).toBeVisible();
  await vendor.getByRole("button", { name: `Approve ${store}` }).click();
  await expect(vendor.getByText("Approved", { exact: true })).toBeVisible();
  await signOut(page);

  await page.getByLabel("Username").fill(`grower-${suffix}`);
  await page.getByLabel("Password", { exact: true }).fill("UniqueGrower2026!");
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

test("the custom admin manages catalog records and blocks non-staff accounts", async ({ page }) => {
  await page.goto("/admin/products");
  await expect(page.getByRole("heading", { name: "Administrator access required" })).toBeVisible();
  await signIn(page, "Shopper");
  await page.goto("/admin/categories");
  await expect(page.getByRole("heading", { name: "Administrator access required" })).toBeVisible();
  await signOut(page);

  const suffix = Date.now().toString(36);
  const rejectedStore = `Test stall ${suffix}`;
  await page.goto("/account?apply=1");
  await page.getByLabel("Your name").fill("Test Vendor");
  await page.getByLabel("Store name").fill(rejectedStore);
  await page.getByLabel("Username").fill(`stall-${suffix}`);
  await page.getByLabel("Password", { exact: true }).fill("UniqueStall2026!");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("heading", { name: "Application pending" })).toBeVisible();
  await signOut(page);

  await signIn(page, "Administrator");
  await page.getByRole("link", { name: "Open admin" }).click();
  await page.getByRole("searchbox", { name: "Search vendors" }).fill(rejectedStore);
  const application = page.getByRole("article").filter({ has: page.getByRole("heading", { name: rejectedStore, exact: true }) });
  await application.getByRole("button", { name: `Reject ${rejectedStore}`, exact: true }).click();
  await application.getByRole("button", { name: "Confirm rejection" }).click();
  await expect(application.getByText("Rejected", { exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  await nav.getByRole("link", { name: "Categories" }).click();
  const categoryName = `Seasonal ${suffix}`;
  const renamed = `Seasonal specials ${suffix}`;
  const product = `Mulberries ${suffix}`;
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByLabel("Category name").fill(categoryName);
  await page.getByRole("button", { name: "Save category" }).click();
  await page.getByRole("button", { name: `Rename ${categoryName}`, exact: true }).click();
  await page.getByLabel("Category name").fill(renamed);
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByRole("heading", { name: renamed, exact: true })).toBeVisible();

  await nav.getByRole("link", { name: "Products" }).click();
  await page.getByRole("button", { name: "Add product" }).click();
  await page.getByLabel("Product name").fill(product);
  await page.getByLabel("Pack size").fill("250 g");
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption({ label: renamed });
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByRole("heading", { name: product, exact: true })).toBeVisible();

  await nav.getByRole("link", { name: "Categories" }).click();
  await expect(page.getByRole("button", { name: `Delete ${renamed}`, exact: true })).toBeDisabled();
  await nav.getByRole("link", { name: "Products" }).click();
  await page.getByRole("button", { name: `Edit ${product}`, exact: true }).click();
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption({ label: "Fresh produce" });
  await page.getByRole("button", { name: "Save product" }).click();
  await page.getByRole("button", { name: `Archive ${product}`, exact: true }).click();
  await page.getByRole("button", { name: `Restore ${product}`, exact: true }).click();
  await expect(page.getByRole("button", { name: `Archive ${product}`, exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Categories" }).click();
  await page.getByRole("button", { name: `Delete ${renamed}`, exact: true }).click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${renamed} deleted.` })).toBeVisible();
  await expect(page.getByRole("heading", { name: renamed, exact: true })).toHaveCount(0);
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

test("account forms, demo portraits, and saved avatar choices work on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/account");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("demo-password");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password", exact: true }).click();
  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Create account form" }).click();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await page.getByRole("button", { name: "Sell on Basketwise", exact: true }).click();
  await expect(page.getByLabel("Store name")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();

  const shopper = page.getByRole("button", { name: "Shopper", exact: true });
  await expect.poll(() => shopper.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await shopper.click();
  await page.getByRole("button", { name: "Change avatar" }).click();
  await expect(page.getByRole("radio", { name: "Peach portrait" })).toBeChecked();
  await page.getByRole("radio", { name: "Blue portrait" }).check();
  await expect(page.getByRole("status").filter({ hasText: "Avatar saved on this device." })).toBeVisible();
  await page.reload();
  await expect(page.locator(".profile-summary img")).toHaveAttribute("src", "/avatars/pantry.webp");
  await signOut(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
