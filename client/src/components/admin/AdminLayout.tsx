import { queryClient } from "@/lib/queryClient";
import { screenCapability } from "@shared/adminCapabilities";
import { OperationsBell } from "@/components/admin/OperationsBell";
import { operationsPath } from "@/lib/businessOperations";
import { Tag as OfferTag, ChevronDown, ChevronRight } from "lucide-react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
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
  MessageSquare, MessageCircle,
  TrendingUp, // PHASE 4: Chef Performance icon
  CalendarClock, // Pre-order Settings icon
} from "lucide-react";
import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { useAdminNotifications } from "@/hooks/useAdminNotifications";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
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
  const { data: adminUser } = useVerifiedAdminSession();
  const legacyStream = Boolean(adminUser && !adminUser.managed);
  const { unreadCount, wsConnected, requestNotificationPermission, clearUnreadCount, lastNotificationType } = useAdminNotifications(legacyStream);

  // State for collapsible groups - all expanded by default
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (groupTitle: string) => {
    setCollapsedGroups(prev => ({
      ...prev,
      [groupTitle]: !prev[groupTitle]
    }));
  };

  const adminId = adminUser?.id ?? null;
  const { registerPush } = usePushNotifications(legacyStream ? adminId : null, "admin");

  useEffect(() => {
    if (!legacyStream || !adminId) return;
    requestNotificationPermission();
    const timer = setTimeout(() => { registerPush(); }, 2000);
    return () => clearTimeout(timer);
  }, [legacyStream, adminId]);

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
      queryClient.clear();
      toast({
        title: "Logged out",
        description: "You have been logged out successfully",
      });
      setLocation("/admin/login");
    }
  };

  // Grouped navigation with elegant organization
  const navigationGroups = [
    {
      title: "Overview",
      items: [
        { name: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
        { name: "Reports", href: "/admin/reports", icon: BarChart3 },
      ]
    },
    {
      title: "Orders & Payments",
      items: [
        { name: "Orders", href: "/admin/orders", icon: ShoppingBag },
        ...(adminUser?.role === "super_admin" && !adminUser.managed
          ? [{name:"RotiHai Direct", href:"/admin/direct", icon:MessageCircle}] : []),
        { name: "Payments", href: "/admin/payments", icon: CreditCard },
        { name: "Pending Checkouts", href: "/admin/pending-checkouts", icon: Clock },
        { name: "Subscriptions", href: "/admin/subscriptions", icon: Calendar },
      ]
    },
    {
      title: "Catalog & Menu",
      items: [
        { name: "Products", href: "/admin/products", icon: Package },
        { name: "Categories", href: "/admin/categories", icon: FolderKanban },
        { name: "Inventory", href: "/admin/inventory", icon: Boxes },
        { name: "Product Offers", href: "/admin/offers", icon: OfferTag },
      ]
    },
    {
      title: "People & Operations",
      items: [
        { name: "Chefs", href: "/admin/chefs", icon: ChefHat },
        { name: "Chef Performance", href: "/admin/chef-performance", icon: TrendingUp },
        { name: "Partners", href: "/admin/partners", icon: Users },
        { name: "Users", href: "/admin/users", icon: Users },
        { name: "Notifications", href: "/admin/notifications", icon: Bell },
      ]
    },
    {
      title: "Settings & Config",
      items: [
        ...(adminUser?.role === "super_admin" ? [{ name:"Features and settings", href:"/admin/settings/environment", icon:ShieldCheck }] : []),
        ...(adminUser?.role === "super_admin" ? [{ name:"Access Management", href:"/admin/settings/access-management", icon:ShieldCheck }] : []),
        ...(adminUser?.permissions?.includes("access.audit") ? [{ name:"Access Audit History", href:"/admin/settings/access-management/audit", icon:ShieldCheck }] : []),
        { name: "Payment Settings", href: "/admin/payment-settings", icon: CreditCard },
        { name: "Delivery Management", href: "/admin/delivery-settings", icon: Truck },
        { name: "Wallet Settings", href: "/admin/wallet-settings", icon: Wallet },
        { name: "Cart Settings", href: "/admin/cart-settings", icon: ShoppingCart },
        { name: "Roti Settings", href: "/admin/roti-settings", icon: Clock },
        { name: "Pre-order Settings", href: "/admin/settings", icon: CalendarClock },
        { name: "Notification Settings", href: "/admin/notification-settings", icon: Bell },
      ]
    },
    {
      title: "Marketing & Rewards",
      items: [
        { name: "Referrals", href: "/admin/referrals", icon: Wallet },
        { name: "Coupons", href: "/admin/coupons", icon: ShoppingCart },
        { name: "Wallet Logs", href: "/admin/wallet-logs", icon: Wallet },
      ]
    },
    {
      title: "Analytics",
      items: [
        { name: "Craving Buddy", href: "/admin/craving-analytics", icon: Eye },
        { name: "Visitor Analytics", href: "/admin/visitor-analytics", icon: Eye },
      ]
    },
  ];

  // Add Business Operations for super_admin and manager
  if (adminUser && (adminUser.managed || ["super_admin", "manager"].includes(adminUser.role))) {
    navigationGroups.push({
      title: "Business",
      items: [
        { name: "Business Operations", href: operationsPath, icon: FolderKanban },
        { name: "Finance", href: "/admin/business-finance", icon: CreditCard },
      ]
    });
  }


  const visibleGroups = !adminUser ? [] : adminUser.managed ? navigationGroups.map(group => ({
    ...group,
    items: group.items.filter(item => {
      if (item.href === "/admin/settings/access-management/audit") return adminUser.permissions?.includes("access.audit");
      const key = screenCapability(item.href);
      return (key && adminUser.permissions?.includes(key)) ||
        (key === "onboarding.view" && adminUser.permissions?.includes("agreements.view"));
    }),
  })).filter(group => group.items.length) : navigationGroups;
  const showOperationsBell = ["super_admin","manager"].includes(adminUser?.role ?? "") ||
    !!adminUser?.permissions?.some(key => key === "onboarding.review" || key === "onboarding.approve");

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100 dark:bg-gradient-to-br dark:from-amber-950 dark:via-orange-950 dark:to-amber-900">
      <div className="lg:flex">
        <div
          className={`fixed inset-0 z-40 lg:hidden ${isSidebarOpen ? "block" : "hidden"}`}
          onClick={() => setIsSidebarOpen(false)}
        >
          <div className="absolute inset-0 bg-black/50"></div>
        </div>

        <aside
          className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw]
            bg-gradient-to-br from-amber-50 via-orange-50 to-amber-100
            dark:from-amber-950 dark:via-orange-950 dark:to-amber-900
            border-r border-amber-200/50 dark:border-amber-800/50
            transform transition-transform lg:translate-x-0 ${
            isSidebarOpen ? "translate-x-0" : "-translate-x-full"
          } flex flex-col shadow-2xl`}
        >
          {/* Header with Roti theme gradient accent */}
          <div className="relative flex items-center justify-between p-4 border-b border-amber-200/50 dark:border-amber-800/50 shrink-0">
            <div className="absolute inset-0 bg-gradient-to-r from-orange-100/50 to-amber-100/50 dark:from-orange-900/30 dark:to-amber-900/30"></div>
            <div className="relative flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-gradient-to-br from-orange-500 to-amber-600 shadow-lg">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <span className="font-bold text-lg bg-gradient-to-r from-orange-700 to-amber-700 dark:from-orange-400 dark:to-amber-400 bg-clip-text text-transparent">
                Admin Panel
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden relative text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100 hover:bg-amber-200/50 dark:hover:bg-amber-800/50"
              onClick={() => setIsSidebarOpen(false)}
              aria-label="Close Admin navigation"
              data-testid="button-close-sidebar"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>

          {/* User info with Roti theme gradient */}
          <div className="relative p-4 border-b border-amber-200/50 dark:border-amber-800/50 shrink-0">
            <div className="absolute inset-0 bg-gradient-to-br from-orange-100/30 to-transparent dark:from-orange-900/20 dark:to-transparent"></div>
            <div className="relative">
              <div className="text-xs text-amber-700 dark:text-amber-400">Logged in as</div>
              <div className="font-semibold text-amber-900 dark:text-amber-100">{adminUser?.username}</div>
              <div className="inline-block mt-1 px-2 py-0.5 text-xs rounded-full bg-gradient-to-r from-orange-200 to-amber-200 dark:from-orange-900/50 dark:to-amber-900/50 text-orange-800 dark:text-orange-200 border border-orange-300 dark:border-orange-700 capitalize">
                {adminUser?.role?.replace("_", " ")}
              </div>
            </div>
          </div>

          {/* Navigation with collapsible grouped sections */}
          <nav aria-label="Admin navigation" className="p-3 space-y-1 flex-1 overflow-y-auto custom-scrollbar">
            {visibleGroups.map((group, groupIndex) => {
              const isCollapsed = collapsedGroups[group.title];
              return (
                <div key={group.title} className={groupIndex > 0 ? "pt-3" : ""}>
                  {/* Collapsible Group Title */}
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.title)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-amber-200/30 dark:hover:bg-amber-900/30 rounded-lg transition-colors group"
                  >
                    <div className="flex items-center gap-2 flex-1">
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-300 dark:via-amber-700 to-transparent"></div>
                      <span className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {group.title}
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-300 dark:via-amber-700 to-transparent"></div>
                    </div>
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 group-hover:text-amber-800 dark:group-hover:text-amber-200 transition-colors" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 group-hover:text-amber-800 dark:group-hover:text-amber-200 transition-colors" />
                    )}
                  </button>

                  {/* Group Items with collapse animation */}
                  <div
                    className={`space-y-0.5 overflow-hidden transition-all duration-300 ${
                      isCollapsed ? "max-h-0 opacity-0" : "max-h-[2000px] opacity-100 mt-1"
                    }`}
                  >
                    {group.items.map((item) => {
                      const isActive = location === item.href || (item.href === "/admin/delivery-settings" &&
                        ["/admin/delivery-areas", "/admin/delivery-time-slots"].includes(location));
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.name}
                          href={item.href}
                          tabIndex={isCollapsed ? -1 : undefined}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => setIsSidebarOpen(false)}
                        >
                          <div
                            className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 cursor-pointer overflow-hidden ${
                              isActive
                                ? "bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-lg shadow-orange-500/30 dark:shadow-orange-900/50"
                                : "text-amber-800 dark:text-amber-200 hover:text-amber-900 dark:hover:text-amber-50 hover:bg-amber-200/40 dark:hover:bg-amber-900/40"
                            }`}
                            data-testid={`link-${item.name.toLowerCase().replace(/\s+/g, "-")}`}
                          >
                            {/* Active indicator line */}
                            {isActive && (
                              <div className="absolute left-0 top-0 bottom-0 w-1 bg-white rounded-r"></div>
                            )}

                            <Icon className={`w-4 h-4 shrink-0 transition-transform group-hover:scale-110 ${isActive ? "drop-shadow-sm" : ""}`} />
                            <span className={`text-sm font-medium ${isActive ? "font-semibold" : ""}`}>
                              {item.name}
                            </span>

                            {/* Hover gradient effect */}
                            {!isActive && (
                              <div className="absolute inset-0 bg-gradient-to-r from-orange-500/0 via-orange-500/5 to-amber-600/0 dark:via-orange-700/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Promotional Banners - Quick Actions */}
            <div className="pt-3">
              <button
                onClick={() => toggleGroup("Quick Actions")}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-amber-200/30 dark:hover:bg-amber-900/30 rounded-lg transition-colors group"
              >
                <div className="flex items-center gap-2 flex-1">
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-300 dark:via-amber-700 to-transparent"></div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    Quick Actions
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-300 dark:via-amber-700 to-transparent"></div>
                </div>
                {collapsedGroups["Quick Actions"] ? (
                  <ChevronRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 group-hover:text-amber-800 dark:group-hover:text-amber-200 transition-colors" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 group-hover:text-amber-800 dark:group-hover:text-amber-200 transition-colors" />
                )}
              </button>
              <div
                className={`overflow-hidden transition-all duration-300 ${
                  collapsedGroups["Quick Actions"] ? "max-h-0 opacity-0" : "max-h-96 opacity-100 mt-1"
                }`}
              >
                {legacyStream && <button
                  onClick={() => setIsPromoBannersOpen(true)}
                  className="group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 cursor-pointer text-amber-800 dark:text-amber-200 hover:text-amber-900 dark:hover:text-amber-50 hover:bg-amber-200/40 dark:hover:bg-amber-900/40 overflow-hidden"
                >
                  <Megaphone className="w-4 h-4 shrink-0 transition-transform group-hover:scale-110" />
                  <span className="text-sm font-medium">Promotional Banners</span>
                  <div className="absolute inset-0 bg-gradient-to-r from-orange-500/0 via-orange-500/5 to-amber-600/0 dark:via-orange-700/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
                </button>}
              </div>
            </div>
          </nav>

          {/* Footer with Roti theme gradient actions */}
          <div className="relative p-3 border-t border-amber-200/50 dark:border-amber-800/50 shrink-0 mt-auto space-y-1.5">
            <div className="absolute inset-0 bg-gradient-to-t from-amber-100/50 dark:from-amber-900/50 to-transparent"></div>
            <Button
              onClick={() => setIsChangePasswordOpen(true)}
              variant="ghost"
              className="relative w-full justify-start gap-3 text-amber-800 dark:text-amber-200 hover:text-amber-900 dark:hover:text-amber-50 hover:bg-amber-200/40 dark:hover:bg-amber-900/40 transition-all"
              data-testid="button-admin-change-password"
            >
              <KeyRound className="w-4 h-4" />
              <span className="text-sm font-medium">Change Password</span>
            </Button>
            <Button
              onClick={handleLogout}
              variant="outline"
              className="relative w-full justify-start gap-3 bg-gradient-to-r from-red-100 to-red-50 dark:from-red-900/30 dark:to-red-900/20 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-100 hover:bg-red-200 dark:hover:bg-red-900/40 hover:border-red-400 dark:hover:border-red-700 transition-all"
              data-testid="button-logout"
            >
              <LogOut className="w-4 h-4" />
              <span className="text-sm font-medium">Logout</span>
            </Button>
          </div>
        </aside>

        <div className="min-w-0 flex-1 lg:pl-64">
          <header className="bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 dark:from-orange-950 dark:via-amber-950 dark:to-orange-950 border-b border-amber-200 dark:border-amber-800 sticky top-0 z-30 shadow-sm">
            <div className="flex items-center justify-between p-4">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100 hover:bg-amber-200/50 dark:hover:bg-amber-800/50"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open Admin navigation"
                data-testid="button-open-sidebar"
              >
                <Menu className="w-6 h-6" />
              </Button>
              <div className="text-lg font-bold lg:block hidden bg-gradient-to-r from-orange-700 to-amber-700 dark:from-orange-400 dark:to-amber-400 bg-clip-text text-transparent">
                RotiHai Admin
              </div>
              <div className="flex items-center gap-2">
                {wsConnected && (
                  <div className="h-2 w-2 bg-green-500 rounded-full animate-pulse" title="Connected"></div>
                )}
                {(legacyStream || showOperationsBell) && <OperationsBell adminId={showOperationsBell ? adminId : null} unreadCount={unreadCount}
                  existingLink={lastNotificationType === "subscription" ? "/admin/subscriptions" : "/admin/payments"} />}
              </div>
            </div>
          </header>

          <main className="p-2 sm:p-6 bg-gradient-to-br from-amber-50/50 via-orange-50/30 to-amber-50/50 dark:from-amber-950/30 dark:via-orange-950/20 dark:to-amber-950/30 min-h-screen">{children}</main>
        </div>
      </div>

      {/* Promotional Banners Drawer */}
      {legacyStream && <PromotionalBannersDrawer
        isOpen={isPromoBannersOpen}
        onOpenChange={setIsPromoBannersOpen}
      />}
      <AdminChangePasswordDialog
        open={isChangePasswordOpen}
        onOpenChange={setIsChangePasswordOpen}
      />
    </div>
  );
}
