import { DeliveryManagementNav, navigation } from "@/components/admin/DeliveryManagementNav";

import { useQuery, useMutation } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminHybridPolicy, AdminHybridPolicyHistory } from "@/components/admin/AdminHybridPolicy";
import { HotelDeliverySetup } from "@/components/admin/HotelDeliverySetup";
import { DeliveryAreaOverview, DeliveryCoveragePreview, type GlobalPricingOverview } from "@/components/admin/DeliveryCoveragePreview";
import { hybridPolicyError, useHybridDelivery } from "@/lib/adminHybridDelivery";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { DeliverySetting, DeliveryPersonnel, DeliveryPartnerPayout } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { Truck, Plus, Trash2, MapPin, Users, UserCog, DollarSign, Edit2, Check, X } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { operationsTheme } from "@/lib/businessOperations";

const path = "/admin/delivery-settings";

export default function AdminDeliverySettings() {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const page = navigation.find(item => item.view === search.get("view")) ?? navigation[0];
  const hotel = search.get("hotel") ?? "";
  const businessType = search.get("type") === "restaurant" ? "restaurant" : "home";
  const hotelRoute = `${path}?view=hotel${hotel ? "&hotel=" + encodeURIComponent(hotel) : ""}`;
  const { toast } = useToast();
  const hybrid = useHybridDelivery();
  const hybridSettings = hybrid.data?.enabled ? hybrid.data : undefined;
  const [newSetting, setNewSetting] = useState({
    name: "",
    minDistance: "",
    maxDistance: "",
    price: "",
    minOrderAmount: "",
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingData, setEditingData] = useState<Partial<DeliverySetting> | null>(null);

  const [newDeliveryPerson, setNewDeliveryPerson] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
  });

  const [newPayoutSlab, setNewPayoutSlab] = useState({
    minDistance: "",
    maxDistance: "",
    payoutAmount: "",
    pincode: "",
  });

  // Delivery Settings Queries
  const { data: overview, isLoading: settingsLoading, isError: settingsError, refetch: retrySettings } = useQuery<GlobalPricingOverview>({
    queryKey: ["/api/admin", "delivery-settings"],
    queryFn: async () => {
      const response = await api.get("/api/admin/delivery-settings", { params: { view: "global" } });
      return response.data;
    },
  });
  const settings = overview?.rates;
  const [showLegacyRates, setShowLegacyRates] = useState(false);
  const displayedRates = settings?.filter(rate => !!rate.pincode?.trim() === showLegacyRates)
    .sort((left, right) => Number(left.minDistance) - Number(right.minDistance)) ?? [];

  // Delivery Personnel Queries
  const { data: deliveryPersonnel, isLoading: personnelLoading } = useQuery<DeliveryPersonnel[]>({
    queryKey: ["/api/admin", "delivery-personnel"],
    queryFn: async () => {
      const response = await api.get("/api/admin/delivery-personnel");
      return response.data;
    },
  });

  // Delivery Partner Payouts Queries
  const { data: payoutSlabs, isLoading: payoutsLoading } = useQuery<DeliveryPartnerPayout[]>({
    queryKey: ["/api/admin", "delivery-partner-payouts"],
    queryFn: async () => {
      const response = await api.get("/api/admin/delivery-partner-payouts");
      return response.data;
    },
  });

  // Delivery Settings Mutations
  const createSettingMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post("/api/admin/delivery-settings", {
        name: data.name,
        minDistance: parseFloat(data.minDistance),
        maxDistance: parseFloat(data.maxDistance),
        price: parseInt(data.price),
        minOrderAmount: parseInt(data.minOrderAmount) || 0,
        pincode: null,
        isActive: true,
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-settings"] });
      setNewSetting({ name: "", minDistance: "", maxDistance: "", price: "", minOrderAmount: "" });
      toast({
        title: "Setting created",
        description: "Delivery setting has been created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Creation failed",
        description: error.response?.data?.message || "Failed to create delivery setting",
        variant: "destructive",
      });
    },
  });

  const updateSettingMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<DeliverySetting> }) => {
      const response = await api.patch(`/api/admin/delivery-settings/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-settings"] });
      setEditingId(null);
      setEditingData(null);
      toast({
        title: "Setting updated",
        description: "Delivery setting has been updated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Update failed",
        description: error.response?.data?.message || "Failed to update delivery setting",
        variant: "destructive",
      });
    },
  });

  const deleteSettingMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/api/admin/delivery-settings/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-settings"] });
      toast({
        title: "Setting deleted",
        description: "Delivery setting has been deleted successfully",
      });
    },
    onError: () => {
      toast({
        title: "Deletion failed",
        description: "Failed to delete delivery setting",
        variant: "destructive",
      });
    },
  });

  // Delivery Personnel Mutations
  const createPersonnelMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post("/api/admin/delivery-personnel", data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-personnel"] });
      setNewDeliveryPerson({ name: "", phone: "", email: "", password: "" });
      toast({
        title: "Delivery person created",
        description: "Delivery person has been created successfully",
      });
    },
    onError: () => {
      toast({
        title: "Creation failed",
        description: "Failed to create delivery person",
        variant: "destructive",
      });
    },
  });

  const updatePersonnelMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<DeliveryPersonnel> }) => {
      const response = await api.patch(`/api/admin/delivery-personnel/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-personnel"] });
      toast({
        title: "Delivery person updated",
        description: "Delivery person has been updated successfully",
      });
    },
    onError: () => {
      toast({
        title: "Update failed",
        description: "Failed to update delivery person",
        variant: "destructive",
      });
    },
  });

  const deletePersonnelMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/api/admin/delivery-personnel/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-personnel"] });
      toast({
        title: "Delivery person deleted",
        description: "Delivery person has been deleted successfully",
      });
    },
    onError: () => {
      toast({
        title: "Deletion failed",
        description: "Failed to delete delivery person",
        variant: "destructive",
      });
    },
  });

  // Delivery Partner Payout Mutations
  const createPayoutMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post("/api/admin/delivery-partner-payouts", {
        minDistance: parseFloat(data.minDistance),
        maxDistance: parseFloat(data.maxDistance),
        payoutAmount: parseInt(data.payoutAmount),
        pincode: data.pincode || null,
        isActive: true,
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-partner-payouts"] });
      setNewPayoutSlab({ minDistance: "", maxDistance: "", payoutAmount: "", pincode: "" });
      toast({
        title: "Payout slab created",
        description: "Delivery partner payout slab has been created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Creation failed",
        description: error?.response?.data?.message || "Failed to create payout slab",
        variant: "destructive",
      });
    },
  });

  const updatePayoutMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<DeliveryPartnerPayout> }) => {
      const response = await api.patch(`/api/admin/delivery-partner-payouts/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-partner-payouts"] });
      toast({
        title: "Payout slab updated",
        description: "Delivery partner payout slab has been updated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Update failed",
        description: error?.response?.data?.message || "Failed to update payout slab",
        variant: "destructive",
      });
    },
  });

  const deletePayoutMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/api/admin/delivery-partner-payouts/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-partner-payouts"] });
      toast({
        title: "Payout slab deleted",
        description: "Delivery partner payout slab has been deleted successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Deletion failed",
        description: error?.response?.data?.message || "Failed to delete payout slab",
        variant: "destructive",
      });
    },
  });

  const handleCreateSetting = () => {
    if (!newSetting.name || !newSetting.minDistance || !newSetting.maxDistance || !newSetting.price) {
      toast({
        title: "Validation error",
        description: "Please fill in all fields",
        variant: "destructive",
      });
      return;
    }

    if (parseFloat(newSetting.minDistance) > parseFloat(newSetting.maxDistance)) {
      toast({
        title: "Validation error",
        description: "Maximum distance cannot be less than minimum distance",
        variant: "destructive",
      });
      return;
    }

    createSettingMutation.mutate(newSetting);
  };

  const handleCreatePersonnel = () => {
    if (!newDeliveryPerson.name || !newDeliveryPerson.phone || !newDeliveryPerson.password) {
      toast({
        title: "Validation error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }

    createPersonnelMutation.mutate(newDeliveryPerson);
  };

  const handleCreatePayoutSlab = () => {
    if (!newPayoutSlab.minDistance || !newPayoutSlab.maxDistance || !newPayoutSlab.payoutAmount) {
      toast({
        title: "Validation error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }

    if (parseFloat(newPayoutSlab.minDistance) >= parseFloat(newPayoutSlab.maxDistance)) {
      toast({
        title: "Validation error",
        description: "Max distance must be greater than min distance",
        variant: "destructive",
      });
      return;
    }

    createPayoutMutation.mutate(newPayoutSlab);
  };

  return (
    <AdminLayout>
      <div className={`mx-auto w-full max-w-screen-2xl space-y-6 ${operationsTheme}`}>
        <div className="rounded-2xl border bg-gradient-to-br from-orange-100 to-card p-5 dark:from-orange-950 sm:p-8">
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight sm:text-4xl">
            <Truck className="w-8 h-8" />
            Delivery Management
          </h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">Set what customers pay, which kitchens can deliver, and how Hotel and Rider delivery is funded.</p>
        </div>
        <DeliveryManagementNav active={page.view} hotelRoute={hotelRoute} />
        {hybrid.isPending && <p role="status">Checking delivery configuration…</p>}
        {hybrid.isError && <p role="alert" className="rounded-xl border bg-card p-4">{hybridPolicyError(hybrid.error, "Unable to load delivery policies.")} <button className="underline" onClick={() => void hybrid.refetch()}>Retry</button></p>}
        {hybrid.data && !hybrid.data.enabled && <p className="rounded-xl border bg-card p-4 text-sm">Hybrid policy editing requires the Hybrid policy schema and <code>ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED</code>. Saved rates are available under Global Delivery Pricing and Hotel / Rider Payouts.</p>}
        <Tabs value={page.tab} className="space-y-6">
          <TabsContent value="partners">
            <section className="space-y-5 rounded-2xl border bg-card p-5 sm:p-7">
              <div><h2 className="text-xl font-semibold">Guide to delivery setup</h2>
                <p className="mt-1 text-sm text-muted-foreground">Choose a business type to see the steps that apply.</p></div>
              <div className="flex flex-wrap gap-2" aria-label="Business type">
                <Button asChild variant={businessType === "home" ? "default" : "outline"}><Link href={`${path}?view=setup&type=home`} aria-current={businessType === "home" ? "true" : undefined}>Home Chef</Link></Button>
                <Button asChild variant={businessType === "restaurant" ? "default" : "outline"}><Link href={`${path}?view=setup&type=restaurant`} aria-current={businessType === "restaurant" ? "true" : undefined}>Hotel / Restaurant</Link></Button>
              </div>
              {businessType === "home" && <p className="rounded-lg bg-muted px-4 py-3 text-sm">Home Chefs use Platform only. Hotel self-delivery, compensation and agreements apply to eligible Hotel / Restaurant kitchens.</p>}
              <ol className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Choose delivery models", "Platform only uses RotiHai Riders. Hybrid also allows a ready Hotel to deliver.", `${path}?view=business&type=${businessType}`],
                  ["Set customer delivery fees", "Manage the global distance schedule and review saved pincode overrides.", `${path}?view=pricing`],
                  ...(businessType === "restaurant" ? [
                    ["Set the Hotel food subtotal minimum", "Choose a kitchen and enter the minimum and delivery radius.", hotelRoute],
                    ["Set Hotel and Rider payouts", "Set below-minimum compensation and the separate contracted Rider rates.", `${path}?view=payouts`],
                    ["Configure Rider fallback and funding", "Record the funding agreement and cap before enabling fallback on a Hotel.", `${path}?view=payouts#rider-funding`],
                    ["Review the agreement and readiness", "Check the effective terms, Partner acceptance, and independent readiness before self-delivery.", hotelRoute],
                  ] : []),
                  ["Review saved and scheduled versions", "Save a draft for review. A Super Admin approves effective dates and publishes Hotel agreements.", `${path}?view=business&type=${businessType}#delivery-policy-history`],
                ].map(([title, description, href], i) => <li key={title} className="rounded-xl border p-4">
                  <Link href={href} className="text-sm font-semibold underline decoration-primary/50 underline-offset-4">{i + 1}. {title}</Link>
                  <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                </li>)}
              </ol>
            </section>
          </TabsContent>
          <TabsContent value="business" className="space-y-4">
            {hybridSettings && <><AdminHybridPolicy key={businessType} kind="businessType" settings={hybridSettings} initialSelection={businessType} />
              <div id="delivery-policy-history"><AdminHybridPolicyHistory /></div></>}
          </TabsContent>
          <TabsContent value="hotel">
            {hybridSettings && <HotelDeliverySetup settings={hybridSettings} hotel={hotel}
              onHotel={id => navigate(`${path}?view=hotel${id ? "&hotel=" + encodeURIComponent(id) : ""}`)} />}
          </TabsContent>

          {/* Delivery Personnel Tab */}
          <TabsContent value="personnel">
            <div className="space-y-6">
              <Button asChild><Link href="/admin/onboarding-drafts?view=riders&start=add">Open Rider onboarding</Link></Button>
              {/* Add New Delivery Person */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Add New Delivery Person
                  </CardTitle>
                  <CardDescription>Register a new delivery personnel</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                    <div className="space-y-2">
                      <Label htmlFor="person-name">Name *</Label>
                      <Input
                        id="person-name"
                        placeholder="Full Name"
                        value={newDeliveryPerson.name}
                        onChange={(e) => setNewDeliveryPerson({ ...newDeliveryPerson, name: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="person-phone">Phone *</Label>
                      <Input
                        id="person-phone"
                        placeholder="Phone Number"
                        value={newDeliveryPerson.phone}
                        onChange={(e) => setNewDeliveryPerson({ ...newDeliveryPerson, phone: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="person-email">Email</Label>
                      <Input
                        id="person-email"
                        type="email"
                        placeholder="Email (optional)"
                        value={newDeliveryPerson.email}
                        onChange={(e) => setNewDeliveryPerson({ ...newDeliveryPerson, email: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="person-password">Password *</Label>
                      <Input
                        id="person-password"
                        type="password"
                        placeholder="Password"
                        value={newDeliveryPerson.password}
                        onChange={(e) => setNewDeliveryPerson({ ...newDeliveryPerson, password: e.target.value })}
                      />
                    </div>
                  </div>
                  <Button onClick={handleCreatePersonnel} disabled={createPersonnelMutation.isPending}>
                    <Plus className="w-4 h-4 mr-2" />
                    Add Delivery Person
                  </Button>
                </CardContent>
              </Card>

              {/* Current Delivery Personnel */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <UserCog className="w-5 h-5" />
                    Delivery Personnel
                  </CardTitle>
                  <CardDescription>Manage your delivery team</CardDescription>
                </CardHeader>
                <CardContent>
                  {personnelLoading ? (
                    <div className="space-y-4">
                      {[...Array(3)].map((_, i) => (
                        <div key={i} className="animate-pulse p-4 bg-slate-50 dark:bg-slate-800 rounded-lg">
                          <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-48 mb-2"></div>
                          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-32"></div>
                        </div>
                      ))}
                    </div>
                  ) : deliveryPersonnel && deliveryPersonnel.length > 0 ? (
                    <div className="space-y-4">
                      {deliveryPersonnel.map((person) => (
                        <div
                          key={person.id}
                          className="p-4 bg-slate-50 dark:bg-slate-800 rounded-lg"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <h3 className="font-semibold text-lg text-slate-900 dark:text-slate-100">
                                {person.name}
                              </h3>
                              <p className="text-sm text-slate-600 dark:text-slate-400">
                                {person.phone} {person.email && `• ${person.email}`}
                              </p>
                              <div className="flex items-center gap-4 mt-2">
                                <span className="text-xs text-slate-500 capitalize">
                                  Status: {person.status}
                                </span>
                                <span className="text-xs text-slate-500">
                                  Deliveries: {person.totalDeliveries}
                                </span>
                                <span className="text-xs text-slate-500">
                                  Rating: {person.rating}★
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-4">
                              <div className="flex items-center gap-2">
                                <Label htmlFor={`active-${person.id}`} className="text-sm">
                                  Active
                                </Label>
                                <Switch
                                  id={`active-${person.id}`}
                                  checked={person.isActive}
                                  onCheckedChange={(checked) =>
                                    updatePersonnelMutation.mutate({
                                      id: person.id,
                                      data: { isActive: checked },
                                    })
                                  }
                                />
                              </div>
                              <Button
                                variant="destructive"
                                size="icon"
                                onClick={() => deletePersonnelMutation.mutate(person.id)}
                                disabled={deletePersonnelMutation.isPending}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <UserCog className="w-12 h-12 mx-auto text-slate-400 mb-4" />
                      <p className="text-slate-600 dark:text-slate-400">No delivery personnel registered</p>
                      <p className="text-sm text-slate-500 dark:text-slate-500 mt-1">
                        Add your first delivery person above
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Delivery Partner Payouts Tab */}
          <TabsContent value="payouts">
            <div className="space-y-6">
              {hybridSettings && <>
                <AdminHybridPolicy kind="hotelPayout" settings={hybridSettings} slabs={settings} />
                <div id="rider-funding"><AdminHybridPolicy kind="riderFunding" settings={hybridSettings} /></div>
              </>}
              {/* Create New Payout Slab */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Add Delivery Partner Payout Slab
                  </CardTitle>
                  <CardDescription>
                    Define distance ranges and payout amounts for delivery boys.
                    <span className="block mt-2 text-sm bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 rounded p-2">
                      💡 <strong>How it works:</strong> When a delivery is created, the distance is calculated and the payout is determined by which distance range it falls into. Leave pincode empty for default slab, or specify for pincode-specific rates.
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-4 mb-4">
                    <div className="space-y-2">
                      <Label htmlFor="payout-min-distance">Min Distance (km) *</Label>
                      <Input
                        id="payout-min-distance"
                        type="number"
                        step="0.1"
                        placeholder="0"
                        value={newPayoutSlab.minDistance}
                        onChange={(e) => setNewPayoutSlab({ ...newPayoutSlab, minDistance: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="payout-max-distance">Max Distance (km) *</Label>
                      <Input
                        id="payout-max-distance"
                        type="number"
                        step="0.1"
                        placeholder="1"
                        value={newPayoutSlab.maxDistance}
                        onChange={(e) => setNewPayoutSlab({ ...newPayoutSlab, maxDistance: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="payout-amount">Payout Amount (₹) *</Label>
                      <Input
                        id="payout-amount"
                        type="number"
                        placeholder="10"
                        value={newPayoutSlab.payoutAmount}
                        onChange={(e) => setNewPayoutSlab({ ...newPayoutSlab, payoutAmount: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="payout-pincode">Pincode (Optional)</Label>
                      <Input
                        id="payout-pincode"
                        type="text"
                        placeholder="400070"
                        value={newPayoutSlab.pincode}
                        onChange={(e) => setNewPayoutSlab({ ...newPayoutSlab, pincode: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2 flex flex-col justify-end">
                      <Button onClick={handleCreatePayoutSlab} disabled={createPayoutMutation.isPending}>
                        <Plus className="w-4 h-4 mr-2" />
                        Add Slab
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Existing Payout Slabs */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <DollarSign className="w-5 h-5" />
                    Current Payout Slabs
                  </CardTitle>
                  <CardDescription>Manage delivery partner payout configurations</CardDescription>
                </CardHeader>
                <CardContent>
                  {payoutsLoading ? (
                    <div className="space-y-4">
                      {[...Array(3)].map((_, i) => (
                        <div key={i} className="animate-pulse p-4 bg-slate-50 dark:bg-slate-800 rounded-lg">
                          <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-48 mb-2"></div>
                          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-32"></div>
                        </div>
                      ))}
                    </div>
                  ) : payoutSlabs && payoutSlabs.length > 0 ? (
                    <div className="space-y-4">
                      {payoutSlabs
                        .sort((a, b) => parseFloat(a.minDistance) - parseFloat(b.minDistance))
                        .map((slab) => (
                          <div
                            key={slab.id}
                            className="p-4 bg-slate-50 dark:bg-slate-800 rounded-lg"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex-1">
                                <h3 className="font-semibold text-lg text-slate-900 dark:text-slate-100">
                                  {slab.minDistance} km - {slab.maxDistance} km
                                </h3>
                                <p className="text-sm text-slate-600 dark:text-slate-400">
                                  Payout: <span className="font-bold text-green-600 dark:text-green-400">₹{slab.payoutAmount}</span>
                                  {slab.pincode && ` • Pincode: ${slab.pincode}`}
                                </p>
                              </div>
                              <div className="flex items-center gap-4">
                                <div className="flex items-center gap-2">
                                  <Label htmlFor={`payout-active-${slab.id}`} className="text-sm">
                                    Active
                                  </Label>
                                  <Switch
                                    id={`payout-active-${slab.id}`}
                                    checked={slab.isActive}
                                    onCheckedChange={(checked) =>
                                      updatePayoutMutation.mutate({
                                        id: slab.id,
                                        data: { isActive: checked },
                                      })
                                    }
                                  />
                                </div>
                                <Button
                                  variant="destructive"
                                  size="icon"
                                  onClick={() => deletePayoutMutation.mutate(slab.id)}
                                  disabled={deletePayoutMutation.isPending}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <DollarSign className="w-12 h-12 mx-auto text-slate-400 mb-4" />
                      <p className="text-slate-600 dark:text-slate-400">No payout slabs configured</p>
                      <p className="text-sm text-slate-500 dark:text-slate-500 mt-1">
                        Add your first payout slab above
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Delivery Settings Tab */}
          <TabsContent value="coverage">
            {overview && <DeliveryCoveragePreview overview={overview} />}
            {settingsLoading && <p role="status">Loading delivery coverage…</p>}
            {settingsError && <p role="alert">Unable to load coverage. <button className="underline" onClick={() => void retrySettings()}>Retry</button></p>}
          </TabsContent>
          <TabsContent value="settings">
            <div className="space-y-6">
              <section className="rounded-xl border bg-card p-5 text-sm">
                <h2 className="text-lg font-semibold">Global Delivery Pricing</h2>
                <p className="mt-1 text-muted-foreground">Manage one customer schedule by chargeable distance. Delivery Fee V2 charges the applicable fee at every ordinary order subtotal.</p>
                {overview && <div className="mt-3 flex flex-wrap gap-2">
                  <span className="rounded-full border px-3 py-1">Delivery Fee V{overview.pricing.pricingVersion}</span>
                  <span className="rounded-full border px-3 py-1">{overview.pricing.rateScope === "global" ? "Global pricing active" : "Pincode overrides first"}</span>
                  {overview.pricing.policyRevision && <span className="rounded-full border px-3 py-1">Policy revision {overview.pricing.policyRevision}</span>}
                </div>}
                {overview && !overview.cutoverRequested && <p className="mt-3 text-muted-foreground">The Global Pricing rollout flag is off.</p>}
                {overview?.cutoverRequested && overview.pricing.rateScope !== "global" && <p className="mt-3 text-muted-foreground">
                  Global Pricing requires Delivery Fee V2 and an effective approved global revision.
                </p>}
                {overview?.issues.length ? <ul aria-label="Global schedule checks" className="mt-3 list-disc space-y-1 pl-5 text-amber-800 dark:text-amber-200">
                  {overview.issues.map(issue => <li key={issue}>{issue}</li>)}
                </ul> : null}
              </section>
              {overview && <DeliveryAreaOverview overview={overview} />}
              {hybrid.isError && <p role="alert" className="text-sm text-destructive">
                {hybridPolicyError(hybrid.error, "Unable to load hybrid delivery configuration.")}
              </p>}
              {hybridSettings && <>
                <AdminHybridPolicy kind="customerPricing" settings={hybridSettings} />
              </>}
              {/* Create New Setting */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Add Global Slab
                  </CardTitle>
                  <CardDescription>Use consecutive hundredths of a kilometre, such as a slab ending at 2.00 km and the next starting at 2.01 km. Approval for global pricing requires positive fees.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-4">
                    <div className="space-y-2">
                      <Label htmlFor="name">Range Name</Label>
                      <Input
                        id="name"
                        placeholder="e.g., Local Area"
                        value={newSetting.name}
                        onChange={(e) => setNewSetting({ ...newSetting, name: e.target.value })}
                        data-testid="input-new-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="minDistance">Min Distance (km)</Label>
                      <Input
                        id="minDistance"
                        type="number"
                        step="0.01"
                        placeholder="0"
                        value={newSetting.minDistance}
                        onChange={(e) => setNewSetting({ ...newSetting, minDistance: e.target.value })}
                        data-testid="input-new-min"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="maxDistance">Max Distance (km)</Label>
                      <Input
                        id="maxDistance"
                        type="number"
                        step="0.01"
                        placeholder="5"
                        value={newSetting.maxDistance}
                        onChange={(e) => setNewSetting({ ...newSetting, maxDistance: e.target.value })}
                        data-testid="input-new-max"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="price">Delivery Fee (₹)</Label>
                      <Input
                        id="price"
                        type="number"
                        placeholder="40"
                        value={newSetting.price}
                        onChange={(e) => setNewSetting({ ...newSetting, price: e.target.value })}
                        data-testid="input-new-price"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="minOrderAmount">Legacy free-delivery minimum (₹)</Label>
                      <Input
                        id="minOrderAmount"
                        type="number"
                        placeholder="150"
                        value={newSetting.minOrderAmount}
                        onChange={(e) => setNewSetting({ ...newSetting, minOrderAmount: e.target.value })}
                        data-testid="input-new-min-order"
                      />
                    </div>
                  </div>
                  <Button onClick={handleCreateSetting} disabled={createSettingMutation.isPending} data-testid="button-create-setting">
                    <Plus className="w-4 h-4 mr-2" />
                    Add Delivery Range
                  </Button>
                </CardContent>
              </Card>

              {/* Existing Settings */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="w-5 h-5" />
                    {showLegacyRates ? "Legacy Pincode Overrides" : "Current Global Slabs"}
                  </CardTitle>
                  <CardDescription>Legacy overrides apply to matching pincodes in compatibility mode.</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button className="mb-4" variant="outline" onClick={() => setShowLegacyRates(value => !value)}>
                    {showLegacyRates ? "View global slabs" : "View legacy pincode overrides"}
                  </Button>
                  {settingsError ? <p role="alert">Unable to load saved slabs. <button className="underline" onClick={() => void retrySettings()}>Retry</button></p> : settingsLoading ? (
                    <div className="space-y-4">
                      {[...Array(3)].map((_, i) => (
                        <div key={i} className="animate-pulse p-4 bg-slate-50 dark:bg-slate-800 rounded-lg">
                          <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-48 mb-2"></div>
                          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-32"></div>
                        </div>
                      ))}
                    </div>
                  ) : displayedRates.length > 0 ? (
                    <div className="space-y-4">
                      {displayedRates.map((setting) => (
                          <div
                            key={setting.id}
                            className="p-4 bg-slate-50 dark:bg-slate-800 rounded-lg"
                            data-testid={`card-setting-${setting.id}`}
                          >
                            {editingId === setting.id ? (
                              <div className="space-y-3">
                                <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
                                  <Input
                                    placeholder="Range Name"
                                    value={editingData?.name || ""}
                                    onChange={(e) => setEditingData({ ...editingData, name: e.target.value })}
                                  />
                                  <Input
                                    type="number"
                                    step="0.01"
                                    placeholder="Min km"
                                    value={editingData?.minDistance || ""}
                                    onChange={(e) => setEditingData({ ...editingData, minDistance: e.target.value as any })}
                                  />
                                  <Input
                                    type="number"
                                    step="0.01"
                                    placeholder="Max km"
                                    value={editingData?.maxDistance || ""}
                                    onChange={(e) => setEditingData({ ...editingData, maxDistance: e.target.value as any })}
                                  />
                                  <Input
                                    type="number"
                                    placeholder="Fee (₹)"
                                    value={editingData?.price || ""}
                                    onChange={(e) => setEditingData({ ...editingData, price: parseInt(e.target.value) || 0 })}
                                  />
                                  <Input
                                    type="number"
                                    aria-label="Legacy free-delivery minimum (₹)"
                                    placeholder="Legacy minimum (₹)"
                                    value={editingData?.minOrderAmount || ""}
                                    onChange={(e) => setEditingData({ ...editingData, minOrderAmount: parseInt(e.target.value) || 0 })}
                                  />
                                  <Input aria-label="Pincode (optional)" inputMode="numeric" maxLength={6} placeholder="All pincodes"
                                    value={editingData?.pincode ?? ""} onChange={(e) => setEditingData({ ...editingData, pincode: e.target.value || null })} />
                                </div>
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      if (editingData) {
                                        updateSettingMutation.mutate({
                                          id: setting.id,
                                          data: editingData,
                                        });
                                      }
                                    }}
                                    disabled={updateSettingMutation.isPending}
                                  >
                                    <Check className="w-4 h-4 mr-1" />
                                    Save
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditingData(null);
                                    }}
                                  >
                                    <X className="w-4 h-4 mr-1" />
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex-1">
                                  <h3 className="font-semibold text-lg text-slate-900 dark:text-slate-100">
                                    {setting.name}
                                  </h3>
                                  <p className="text-sm text-slate-600 dark:text-slate-400">
                                    {setting.minDistance} km - {setting.maxDistance} km · {setting.pincode || "All pincodes"}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-2 mt-1">
                                    <p className="text-lg font-bold text-primary">₹{setting.price}</p>
                                    <p className="text-sm text-slate-600 dark:text-slate-400">
                                      Legacy free-delivery minimum: ₹{setting.minOrderAmount || 0}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-4">
                                  <div className="flex items-center gap-2">
                                    <Label htmlFor={`active-${setting.id}`} className="text-sm">
                                      Active
                                    </Label>
                                    <Switch
                                      id={`active-${setting.id}`}
                                      checked={setting.isActive}
                                      onCheckedChange={(checked) =>
                                        updateSettingMutation.mutate({
                                          id: setting.id,
                                          data: { isActive: checked },
                                        })
                                      }
                                      data-testid={`switch-active-${setting.id}`}
                                    />
                                  </div>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    aria-label={`Edit ${setting.name}`}
                                    onClick={() => {
                                      setEditingId(setting.id);
                                      setEditingData(setting);
                                    }}
                                    data-testid={`button-edit-${setting.id}`}
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    aria-label={`Delete ${setting.name}`}
                                    onClick={() => deleteSettingMutation.mutate(setting.id)}
                                    disabled={deleteSettingMutation.isPending}
                                    data-testid={`button-delete-${setting.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <MapPin className="w-12 h-12 mx-auto text-slate-400 mb-4" />
                      <p className="text-slate-600 dark:text-slate-400">{showLegacyRates ? "No saved pincode overrides" : "No global delivery slabs configured"}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </AdminLayout>
  );
}
