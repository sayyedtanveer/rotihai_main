import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import api from "@/lib/apiClient";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Users,
  ChefHat,
  KeyRound,
  LogOut,
  Menu,
  X,
  ShieldCheck,
  FolderKanban,
  Grid3x3,
  Calendar,
  BarChart3,
  Boxes,
  Bell,
  CreditCard,
  Truck,
  Wallet, // Import Wallet icon
  ShoppingCart, // Import ShoppingCart icon
  Megaphone, // Import Megaphone icon
  Clock,
  Eye, // Import Eye icon for visitor analytics
  MessageSquare, // Import MessageSquare icon for SMS settings
  MapPin, // Import MapPin icon for delivery areas
  TrendingUp, // PHASE 4: Chef Performance icon
  CalendarClock, // Pre-order Settings icon
  Tag, // New: Tag icon for offers
} from "lucide-react";
import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { useAdminNotifications } from "@/hooks/useAdminNotifications";
import { usePushNotifications } from "@/hooks/usePushNotifications";

import SubscriptionDrawer from "@/components/SubscriptionDrawer";
import PromotionalBannersDrawer from "@/components/admin/PromotionalBannersDrawer";
import { AdminChangePasswordDialog } from "@/components/admin/AdminChangePasswordDialog";

interface AdminLayoutProps {
  children: React.ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isPromoBannersOpen, setIsPromoBannersOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const { unreadCount, wsConnected, requestNotificationPermission, clearUnreadCount, lastNotificationType } = useAdminNotifications();

  const adminUser = JSON.parse(localStorage.getItem("adminUser") || "{}");

  const [adminId] = useState<string | null>(() => {
    try {
      const token = localStorage.getItem("adminToken");
      if (!token) return null;
      return JSON.parse(atob(token.split('.')[1])).adminId || null;
    } catch {
      return null;
    }
  });
  const { registerPush } = usePushNotifications(adminId, "admin");

  useEffect(() => {
    requestNotificationPermission();
    if (adminId) {
      const timer = setTimeout(() => { registerPush(); }, 2000);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    if (location === "/admin/payments" || location === "/admin/subscriptions") {
      clearUnreadCount();
    }
  }, [location]);

  const handleLogout = async () => {
    try {
      await api.post("/api/admin/auth/logout");
    } catch (error) {
      console.error("Logout error:", error);
      // Continue with logout even if API call fails (token might be expired)
    } finally {
      // Always clear local storage and redirect
      localStorage.removeItem("adminToken");
      localStorage.removeItem("adminUser");
      toast({
        title: "Logged out",
        description: "You have been logged out successfully",
      });
      setLocation("/admin/login");
    }
  };

  const navigation = [
    { name: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
    { name: "Orders", href: "/admin/orders", icon: ShoppingBag },
    { name: "Payments", href: "/admin/payments", icon: CreditCard },
    { name: "Pending Checkouts", href: "/admin/pending-checkouts", icon: Clock },
    { name: "Payment Settings", href: "/admin/payment-settings", icon: CreditCard },
    { name: "Products", href: "/admin/products", icon: Package },
    { name: "Inventory", href: "/admin/inventory", icon: Boxes },
    { name: "Categories", href: "/admin/categories", icon: FolderKanban },
    { name: "Chefs", href: "/admin/chefs", icon: ChefHat },
    { name: "Users", href: "/admin/users", icon: Users },
    { name: "Notifications", href: "/admin/notifications", icon: Bell },
    { name: "Reports", href: "/admin/reports", icon: BarChart3 },
    { name: "Chef Performance", href: "/admin/chef-performance", icon: TrendingUp },
  ];

  if (adminUser.role === "super_admin") {
    navigation.push({ name: "Admin Management", href: "/admin/admins", icon: ShieldCheck });
  }

  // Add Partners navigation item
  navigation.push({ name: "Partners", href: "/admin/partners", icon: Users });


  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 dark:bg-gradient-to-br dark:from-slate-900 dark:via-slate-800 dark:to-slate-900">
      <div className="lg:flex">
        <div
          className={`fixed inset-0 z-40 lg:hidden ${isSidebarOpen ? "block" : "hidden"}`}
          onClick={() => setIsSidebarOpen(false)}
        >
          <div className="absolute inset-0 bg-black/50"></div>
        </div>

        <aside
          className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw] bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 transform transition-transform lg:translate-x-0 ${
            isSidebarOpen ? "translate-x-0" : "-translate-x-full"
          } flex flex-col`}
        >
          <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-primary" />
              <span className="font-bold text-lg">Admin Panel</span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setIsSidebarOpen(false)}
              data-testid="button-close-sidebar"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>

          <div className="p-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <div className="text-sm text-slate-600 dark:text-slate-400">Logged in as</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{adminUser.username}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">{adminUser.role?.replace("_", " ")}</div>
          </div>

          <nav className="p-4 space-1 flex-1 overflow-y-auto">
            {navigation.map((item) => {
              const isActive = location === item.href;
              const Icon = item.icon;
              return (
                <Link key={item.name} href={item.href}>
                  <div
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                    }`}
                    data-testid={`link-${item.name.toLowerCase().replace(" ", "-")}`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="font-medium">{item.name}</span>
                  </div>
                </Link>
              );
            })}
            <Link href="/admin/subscriptions">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/subscriptions" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Calendar className="w-5 h-5" />
                <span>Subscriptions</span>
              </div>
            </Link>
            {/* Promotional Banners - Open in Drawer */}
            <button
              onClick={() => setIsPromoBannersOpen(true)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <Megaphone className="w-5 h-5" />
              <span>Promotional Banners</span>
            </button>
            <Link href="/admin/delivery-settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/delivery-settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Truck className="w-5 h-5" />
                <span>Delivery Settings</span>
              </div>
            </Link>
            <Link href="/admin/delivery-areas">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/delivery-areas" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <MapPin className="w-5 h-5" />
                <span>Delivery Areas</span>
              </div>
            </Link>
            {/* Wallet Settings Link */}
            <Link href="/admin/wallet-settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/wallet-settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Wallet className="w-5 h-5" />
                <span>Wallet Settings</span>
              </div>
            </Link>
            {/* Cart Settings Link */}
            <Link href="/admin/cart-settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/cart-settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <ShoppingCart className="w-5 h-5" />
                <span>Cart Settings</span>
              </div>
            </Link>
            <Link href="/admin/roti-settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/roti-settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Clock className="w-5 h-5" />
                <span>Roti Settings</span>
              </div>
            </Link>
            <Link href="/admin/settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <CalendarClock className="w-5 h-5" />
                <span>Pre-order Settings</span>
              </div>
            </Link>
            <Link href="/admin/delivery-time-slots">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/delivery-time-slots" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Calendar className="w-5 h-5" />
                <span>Delivery Time Slots</span>
              </div>
            </Link>
            <Link href="/admin/referrals">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/referrals" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Wallet className="w-5 h-5" />
                <span>Referrals</span>
              </div>
            </Link>
            <Link href="/admin/coupons">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/coupons" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <ShoppingCart className="w-5 h-5" />
                <span>Coupons</span>
              </div>
            </Link>
            <Link href="/admin/offers">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/offers" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Tag className="w-5 h-5" />
                <span>Product Offers</span>
              </div>
            </Link>
            <Link href="/admin/wallet-logs">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/wallet-logs" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Wallet className="w-5 h-5" />
                <span>Wallet Logs</span>
              </div>
            </Link>
            <Link href="/admin/visitor-analytics">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/visitor-analytics" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Eye className="w-5 h-5" />
                <span>Visitor Analytics</span>
              </div>
            </Link>
            <Link href="/admin/notification-settings">
              <div className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors cursor-pointer ${location === "/admin/notification-settings" ? "bg-primary text-primary-foreground" : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"}`}>
                <Bell className="w-5 h-5" />
                <span>Notification Settings</span>
              </div>
            </Link>
          </nav>

          <div className="p-4 border-t border-slate-200 dark:border-slate-700 shrink-0 mt-auto space-y-2">
            <Button
              onClick={() => setIsChangePasswordOpen(true)}
              variant="ghost"
              className="w-full justify-start gap-3"
              data-testid="button-admin-change-password"
            >
              <KeyRound className="w-5 h-5" />
              <span>Change Password</span>
            </Button>
            <Button
              onClick={handleLogout}
              variant="outline"
              className="w-full justify-start gap-3"
              data-testid="button-logout"
            >
              <LogOut className="w-5 h-5" />
              <span>Logout</span>
            </Button>
          </div>
        </aside>

        <div className="flex-1 lg:pl-64">
          <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-30">
            <div className="flex items-center justify-between p-4">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                onClick={() => setIsSidebarOpen(true)}
                data-testid="button-open-sidebar"
              >
                <Menu className="w-6 h-6" />
              </Button>
              <div className="text-lg font-semibold lg:block hidden">RotiHai Admin</div>
              <div className="flex items-center gap-2">
                {wsConnected && (
                  <div className="h-2 w-2 bg-green-500 rounded-full animate-pulse" title="Connected"></div>
                )}
                <Link href={lastNotificationType === "subscription" ? "/admin/subscriptions" : "/admin/payments"}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative"
                    data-testid="button-notifications"
                  >
                    <Bell className="w-5 h-5" />
                    {unreadCount > 0 && (
                      <Badge
                        className="absolute -top-1 -right-1 h-5 min-w-5 flex items-center justify-center p-0 text-xs bg-red-500 hover:bg-red-600"
                        data-testid="badge-notification-count"
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </Badge>
                    )}
                  </Button>
                </Link>
              </div>
            </div>
          </header>

          <main className="p-6 bg-gradient-to-br from-transparent via-blue-50/30 to-transparent dark:via-slate-800/20 min-h-screen">{children}</main>
        </div>
      </div>

      {/* Promotional Banners Drawer */}
      <PromotionalBannersDrawer
        isOpen={isPromoBannersOpen}
        onOpenChange={setIsPromoBannersOpen}
      />
      <AdminChangePasswordDialog
        open={isChangePasswordOpen}
        onOpenChange={setIsChangePasswordOpen}
      />
    </div>
  );
}
