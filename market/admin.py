from django.contrib import admin

from .models import Category, Commission, ImportRun, Inventory, Listing, Order, OrderItem, Payment, Platform, PlatformProduct, Product, ProductPrice, Vendor, VendorOrder

admin.site.site_header = "Basketwise administration"
admin.site.site_title = "Basketwise admin"


@admin.register(Vendor)
class VendorAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("name", "owner__username")
    actions = ("approve", "reject")

    @admin.action(description="Approve selected vendor accounts")
    def approve(self, request, queryset):
        self.message_user(request, f"Approved {queryset.update(status=Vendor.Status.APPROVED)} vendors.")

    @admin.action(description="Reject selected vendor accounts")
    def reject(self, request, queryset):
        self.message_user(request, f"Rejected {queryset.update(status=Vendor.Status.REJECTED)} vendors.")


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ("name", "pack", "brand", "category", "active")
    list_filter = ("active", "category")
    search_fields = ("name", "brand", "barcode")
    prepopulated_fields = {"slug": ("name", "pack")}


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    prepopulated_fields = {"slug": ("name",)}


class ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class VendorOrderInline(admin.TabularInline):
    model = VendorOrder
    can_delete = False
    extra = 0
    show_change_link = True
    readonly_fields = ("vendor", "vendor_name", "subtotal", "status")


@admin.register(Order)
class OrderAdmin(ReadOnlyAdmin):
    list_display = ("id", "customer", "total", "created_at")
    search_fields = ("id", "customer__username", "recipient")
    inlines = (VendorOrderInline,)


@admin.register(VendorOrder)
class VendorOrderAdmin(ReadOnlyAdmin):
    list_display = ("id", "order", "vendor", "subtotal", "status")
    list_filter = ("status",)


admin.site.register([Listing, Inventory, Platform, PlatformProduct])
admin.site.register([ImportRun, ProductPrice, OrderItem, Payment, Commission], ReadOnlyAdmin)
