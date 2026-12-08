
import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin/AdminLayout";
import api from "@/lib/apiClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { getImageUrl, handleImageError } from "@/lib/imageUrl";
import { adminApiRequest } from "@/hooks/useAdminAuth";
import { queryClient } from "@/lib/queryClient";
import type { Chef, Category } from "@shared/schema";
import { Star, Pencil, Trash2, Plus, Store, Loader2, MapPin, BadgeCheck, ShieldCheck, ShieldOff, Home, Building2, Calendar } from "lucide-react";
import { ImageUploader } from "@/components/ImageUploader";
import { formatTime12Hour, formatSlotRange } from "@shared/timeFormatter";
import { getDeliveryAreas } from "@/lib/deliveryAreas";
import { VendorDeliveryPolicy } from "@/components/admin/VendorDeliveryPolicy";
import { EffectiveHotelDelivery } from "@/components/admin/EffectiveHotelDelivery";
import { useHybridDelivery } from "@/lib/adminHybridDelivery";
import { useSearch } from "wouter";

export default function AdminChefs() {
  const { toast } = useToast();
  const requestedChef = new URLSearchParams(useSearch()).get("chef");
  const openedFromLink = useRef<string | null>(null);
  
  // Search, Filter, and Pagination States
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // all, active, inactive
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;
  
  const [editingChef, setEditingChef] = useState<Chef | null>(null);
  const [deletingChef, setDeletingChef] = useState<Chef | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    image: "",
    rating: "4.5",
    reviewCount: 0,
    categoryId: "",
    address: "",
    // Structured address fields
    addressBuilding: "",
    addressStreet: "",
    addressArea: "",
    addressCity: "Mumbai",
    addressPincode: "",
    latitude: 19.0728,
    longitude: 72.8826,
    maxDeliveryDistanceKm: 5,
    freeDeliveryThreshold: 200,
    servicePincodes: null as string[] | null,
    isVerified: false, // Verified chef badge (verified by us)
    // FSSAI / Compliance (all optional)
    fssaiNumber: "",
    chefType: "",
    fssaiVerified: false,
    complianceStatus: "pending" as "pending" | "verified" | "rejected",
    // ✅ Auto Schedule Configuration (optional, Phase 4)
    autoScheduleEnabled: false,
    openingTime: "",
    closingTime: "",
    // ✅ Pre-order Configuration
    lunchEnabled: true,
    lunchMinNoticeHours: 24,
    dinnerEnabled: true,
    dinnerMinNoticeHours: 12,
    fulfillmentMode: "both" as "instant" | "preorder" | "both",
    allowManualOrderAssignment: false,
  });

  const { data: hybridDelivery } = useHybridDelivery(isAddDialogOpen || !!editingChef);
  const hybridEnabled = hybridDelivery?.enabled === true;
  const hybridPolicies = hybridEnabled ? hybridDelivery.policies ?? [] : [];
  const extraBusinessTypes = hybridPolicies
    .filter((policy) => policy.kind === "businessType" && policy.status === "approved" && !["home", "restaurant"].includes(policy.key))
    .map((policy) => policy.key);
  const savedChefType = editingChef?.chefType ?? "";
  const savedMaxDeliveryDistance = editingChef?.maxDeliveryDistanceKm || 5;
  const businessPolicy = hybridDelivery?.effectiveCategories?.find(policy => policy.key === savedChefType);
  const vendorPolicy = hybridPolicies.filter((policy) => policy.kind === "vendor").find((policy) => policy.key === editingChef?.id);
  const editableBusinessType = savedChefType === "restaurant" || extraBusinessTypes.includes(savedChefType);
  const businessConfig = businessPolicy?.config;
  const profileChanged = formData.chefType !== savedChefType || formData.maxDeliveryDistanceKm !== savedMaxDeliveryDistance;

  // Separate state for servicePincodes input display (allows partial typing)
  const [servicePincodesInput, setServicePincodesInput] = useState("");

  // Geocoding states
  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [geocodeError, setGeocodeError] = useState("");
  const geocodeTimeoutRef = useRef<NodeJS.Timeout>();

  const { data: chefs, isLoading } = useQuery<Chef[]>({
    queryKey: ["/api/admin", "chefs"],
    queryFn: async () => {
      const response = await adminApiRequest("/api/admin/chefs");
      if (!response.ok) throw new Error("Failed to fetch chefs");
      return response.json();
    },
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["/api/admin", "categories"],
    queryFn: async () => {
      const response = await adminApiRequest("/api/admin/categories");
      if (!response.ok) throw new Error("Failed to fetch categories");
      return response.json();
    },
  });

  // Load delivery areas for admin area select to avoid mismatched free-text areas
  const [deliveryAreas, setDeliveryAreas] = useState<string[]>([]);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const areas = await getDeliveryAreas();
        if (mounted && Array.isArray(areas)) setDeliveryAreas(areas);
      } catch (e) {
        console.warn("Failed to load delivery areas for admin select", e);
      }
    })();
    return () => { mounted = false; };
  }, []);

  // When editing a chef, sync the form data when the dialog opens
  useEffect(() => {
    if (editingChef) {
      handleEdit(editingChef);
    }
  }, [editingChef?.id]); // Re-sync only when chef ID changes

  const createChefMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const response = await adminApiRequest("/api/admin/chefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to create chef");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "chefs"] });
      setIsAddDialogOpen(false);
      resetForm();
      toast({ title: "Success", description: "Chef created successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create chef", variant: "destructive" });
    },
  });

  const updateChefMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Chef> }) => {
      const response = await adminApiRequest(`/api/admin/chefs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to update chef");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "chefs"] });
      setEditingChef(null);
      toast({ title: "Success", description: "Chef updated successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update chef", variant: "destructive" });
    },
  });

  const deleteChefMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await adminApiRequest(`/api/admin/chefs/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Failed to delete chef");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "chefs"] });
      setDeletingChef(null);
      toast({ title: "Success", description: "Chef deleted successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete chef", variant: "destructive" });
    },
  });

  const toggleChefStatusMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const response = await adminApiRequest(`/api/admin/chefs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!response.ok) throw new Error("Failed to update chef status");
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "chefs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chefs"] });
      toast({
        title: data.isActive ? "Chef is now OPEN" : "Chef is now CLOSED",
        description: data.isActive
          ? `${data.name} is now accepting orders`
          : `${data.name} will appear as unavailable to customers`
      });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update chef status", variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({
      name: "",
      description: "",
      image: "",
      rating: "4.5",
      reviewCount: 0,
      categoryId: "",
      address: "",
      // Structured address fields
      addressBuilding: "",
      addressStreet: "",
      addressArea: "",
      addressCity: "Mumbai",
      addressPincode: "",
      latitude: 19.0728,
      longitude: 72.8826,
      maxDeliveryDistanceKm: 5,
      freeDeliveryThreshold: 200,
      servicePincodes: null,
      isVerified: false,
      // FSSAI / Compliance
      fssaiNumber: "",
      chefType: "",
      fssaiVerified: false,
      complianceStatus: "pending",
      // ✅ Auto Schedule Configuration
      autoScheduleEnabled: false,
      openingTime: "",
      closingTime: "",
      // ✅ Pre-order Configuration
      lunchEnabled: true,
      lunchMinNoticeHours: 24,
      dinnerEnabled: true,
      dinnerMinNoticeHours: 12,
      fulfillmentMode: "both",
      allowManualOrderAssignment: false,
    });
    setServicePincodesInput(""); // Reset display input
    setGeocodeError("");
  };

  // Auto-geocode address with debounce - triggered by area OR pincode field change
  const handleAddressChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));

    // Trigger geocoding when area OR pincode changes
    if (field !== "addressArea" && field !== "addressPincode") {
      setGeocodeError("");
      return;
    }

    setGeocodeError("");

    if (geocodeTimeoutRef.current) {
      clearTimeout(geocodeTimeoutRef.current);
    }

    // Need both area and pincode for accurate geocoding
    const area = field === "addressArea" ? value.trim() : formData.addressArea?.trim();
    const pincode = field === "addressPincode" ? value.trim() : formData.addressPincode?.trim();

    if (!area || !pincode) {
      // Don't geocode until we have both area and pincode
      return;
    }

    geocodeTimeoutRef.current = setTimeout(async () => {
      try {
        setIsGeocodingAddress(true);

        // Use the NEW accurate geocoding endpoint with structured fields
        const response = await api.post("/api/geocode-full-address", {
          building: formData.addressBuilding?.trim() || "",
          street: formData.addressStreet?.trim() || "",
          area: area,
          pincode: pincode,
        });

        const data = response.data;
        if (data.success) {
          setFormData(prev => ({
            ...prev,
            latitude: data.latitude,
            longitude: data.longitude,
          }));
          setGeocodeError("");

          // Show accuracy level to admin
          const accuracy = data.accuracy as 'exact' | 'street' | 'area' | 'pincode';
          const accuracyLabel = {
            'exact': '🎯 Exact location',
            'street': '📍 Street-level',
            'area': '🗺️ Area-level',
            'pincode': '📮 Pincode center'
          }[accuracy] || 'Location found';

          toast({
            title: accuracyLabel,
            description: `${area}, ${pincode} - (${data.latitude.toFixed(4)}, ${data.longitude.toFixed(4)})`,
          });
        } else {
          setGeocodeError(data.message || "Could not find location");
        }
      } catch (error) {
        setGeocodeError("Error geocoding address");
        console.error("Geocoding error:", error);
      } finally {
        setIsGeocodingAddress(false);
      }
    }, 1000); // 1 second debounce
  };

  const handleEdit = (chef: Chef) => {
    setEditingChef(chef);

    // Parse old address format if structured fields are empty
    let addressBuilding = (chef as any).addressBuilding || "";
    let addressStreet = (chef as any).addressStreet || "";
    let addressArea = (chef as any).addressArea || "";
    let addressCity = (chef as any).addressCity || "Mumbai";
    let addressPincode = (chef as any).addressPincode || "";

    // If old address exists but new structured fields are empty, parse the old format
    const oldAddress = (chef as any).address || "";
    if (oldAddress && !addressBuilding && !addressStreet && !addressArea) {
      const parts = oldAddress.split(",").map((p: string) => p.trim());
      if (parts.length >= 2) {
        // Format: "Building, Street, Area, City, Pincode"
        addressBuilding = parts[0] || "";
        addressStreet = parts[1] || "";
        addressArea = parts[2] || "";
        addressCity = parts[3] || "Mumbai";
        addressPincode = parts[4] || "";
      }
    }

    setFormData({
      name: chef.name,
      description: chef.description,
      image: chef.image,
      rating: chef.rating,
      reviewCount: chef.reviewCount,
      categoryId: chef.categoryId,
      address: oldAddress,
      // Structured address fields
      addressBuilding,
      addressStreet,
      addressArea,
      addressCity,
      addressPincode,
      latitude: (chef as any).latitude || 19.0728,
      longitude: (chef as any).longitude || 72.8826,
      maxDeliveryDistanceKm: (chef as any).maxDeliveryDistanceKm || 5,
      freeDeliveryThreshold: (chef as any).freeDeliveryThreshold ?? 200,
      servicePincodes: (chef as any).servicePincodes || null,
      isVerified: (chef as any).isVerified === true,
      // FSSAI / Compliance
      fssaiNumber: (chef as any).fssaiNumber || "",
      chefType: (chef as any).chefType || "",
      fssaiVerified: (chef as any).fssaiVerified === true,
      complianceStatus: (chef as any).complianceStatus || "pending",
      // ✅ Auto Schedule Configuration
      autoScheduleEnabled: (chef as any).autoScheduleEnabled === true,
      openingTime: (chef as any).openingTime || "",
      closingTime: (chef as any).closingTime || "",
      // ✅ Pre-order Configuration
      lunchEnabled: (chef as any).preorderSettings?.lunchEnabled ?? true,
      lunchMinNoticeHours: (chef as any).preorderSettings?.lunchMinNoticeHours ?? 24,
      dinnerEnabled: (chef as any).preorderSettings?.dinnerEnabled ?? true,
      dinnerMinNoticeHours: (chef as any).preorderSettings?.dinnerMinNoticeHours ?? 12,
      fulfillmentMode: (chef as any).fulfillmentMode || "both",
      allowManualOrderAssignment: (chef as any).allowManualOrderAssignment === true,
    });
    // Initialize servicePincodes input field with comma-separated values
    const servicePincodes = (chef as any).servicePincodes;
    setServicePincodesInput(Array.isArray(servicePincodes) ? servicePincodes.join(", ") : "");
    setGeocodeError("");
  };

  useEffect(() => {
    if (requestedChef !== openedFromLink.current) {
      const chef = chefs?.find(item => item.id === requestedChef);
      if (chef) {
        openedFromLink.current = chef.id;
        handleEdit(chef);
      } else if (!requestedChef) {
        openedFromLink.current = null;
      }
    }
  }, [requestedChef, chefs]);

  const handleUpdate = () => {
    // Validate required fields
    if (!formData.name.trim()) {
      toast({ title: "Error", description: "Chef name is required", variant: "destructive" });
      return;
    }
    if (!formData.categoryId.trim()) {
      toast({ title: "Error", description: "Category is required", variant: "destructive" });
      return;
    }
    if (!formData.addressArea.trim()) {
      toast({ title: "Error", description: "Delivery area (address area) is required", variant: "destructive" });
      return;
    }

    if (editingChef) {
      console.log("🔥 Updating chef with data:", { id: editingChef.id, data: formData, maxDeliveryDistanceKm: formData.maxDeliveryDistanceKm });
      updateChefMutation.mutate({ id: editingChef.id, data: formData });
    }
  };

  const handleCreate = () => {
    // Validate required fields
    if (!formData.name.trim()) {
      toast({ title: "Error", description: "Chef name is required", variant: "destructive" });
      return;
    }
    if (!formData.categoryId.trim()) {
      toast({ title: "Error", description: "Category is required", variant: "destructive" });
      return;
    }
    if (!formData.addressArea.trim()) {
      toast({ title: "Error", description: "Delivery area (address area) is required", variant: "destructive" });
      return;
    }
    if (!formData.image.trim()) {
      toast({ title: "Error", description: "Chef image is required", variant: "destructive" });
      return;
    }

    createChefMutation.mutate(formData);
  };

  const handleDelete = () => {
    if (deletingChef) {
      deleteChefMutation.mutate(deletingChef.id);
    }
  };

  // Filter and Search Logic
  const filteredChefs = chefs?.filter((chef) => {
    const matchesSearch = 
      chef.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      chef.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (chef.addressArea && chef.addressArea.toLowerCase().includes(searchQuery.toLowerCase()));
    
    const matchesStatus = 
      statusFilter === "all" || 
      (statusFilter === "active" && chef.isActive !== false) ||
      (statusFilter === "inactive" && chef.isActive === false);
    
    const matchesCategory = 
      categoryFilter === "all" || chef.categoryId === categoryFilter;
    
    return matchesSearch && matchesStatus && matchesCategory;
  }) || [];

  // Pagination
  const totalPages = Math.ceil(filteredChefs.length / itemsPerPage);
  const paginatedChefs = filteredChefs.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">Chefs & Restaurants</h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">Manage partner chefs and restaurants</p>
          </div>
          <Button onClick={() => setIsAddDialogOpen(true)} data-testid="button-add-chef">
            <Plus className="w-4 h-4 mr-2" />
            Add Chef
          </Button>
        </div>

        {/* Search and Filters */}
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <Input
                  placeholder="Search by name, description, or area..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full"
                />
              </div>
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active Only</SelectItem>
                  <SelectItem value="inactive">Inactive Only</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={categoryFilter}
                onValueChange={(value) => {
                  setCategoryFilter(value);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Filter by category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories?.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
              Showing {paginatedChefs.length} of {filteredChefs.length} chefs
              {filteredChefs.length !== chefs?.length && ` (${chefs?.length} total)`}
            </p>
          </CardContent>
        </Card>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {[...Array(8)].map((_, i) => (
              <Card key={i} className="animate-pulse">
                <div className="aspect-video bg-slate-200 dark:bg-slate-700"></div>
                <CardContent className="p-3">
                  <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-3/4 mb-2"></div>
                  <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-1/2"></div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : filteredChefs.length > 0 ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {paginatedChefs.map((chef) => {
              // Use computed isCurrentlyOpen (schedule-aware) for display; fall back to isActive for non-scheduled chefs
              const isOpen = (chef as any).isCurrentlyOpen !== undefined ? (chef as any).isCurrentlyOpen : (chef.isActive !== false);
              return (
              <Card
                key={chef.id}
                data-testid={`card-chef-${chef.id}`}
                className={!isOpen ? "opacity-60" : ""}
              >
                <div className="relative">
                  <img
                    src={chef.image}
                    alt={chef.name}
                    className={`w-full aspect-video object-cover rounded-t-lg ${!isOpen ? "grayscale" : ""}`}
                  />
                  {!isOpen && (
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-t-lg">
                      <Badge variant="destructive" className="text-sm">
                        CLOSED
                      </Badge>
                    </div>
                  )}
                </div>
                <CardContent className="p-3">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1 flex-wrap min-w-0">
                      <h3 className={`font-semibold text-sm text-slate-900 dark:text-slate-100 truncate ${!isOpen ? "text-muted-foreground" : ""}`}>
                        {chef.name}
                      </h3>
                      {(chef as any).isVerified && (
                        <BadgeCheck className="h-3.5 w-3.5 text-green-600 shrink-0"><title>Verified by Roti Hai</title></BadgeCheck>
                      )}
                      {(chef as any).fssaiVerified && (
                        <span className="text-xs" title="FSSAI Verified">🛡️</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Store className={`h-3.5 w-3.5 ${chef.isActive !== false ? "text-green-600" : "text-red-600"}`} />
                      <Switch
                        checked={chef.isActive !== false}
                        onCheckedChange={(checked) =>
                          toggleChefStatusMutation.mutate({ id: chef.id, isActive: checked })
                        }
                        disabled={toggleChefStatusMutation.isPending}
                        data-testid={`switch-chef-status-${chef.id}`}
                        className="scale-75"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mb-2 line-clamp-2">{chef.description}</p>
                  
                  {/* ✅ Phase 4: Calculated Restaurant Status Display */}
                  {(chef as any).autoScheduleEnabled && (
                    <div className="mb-3 p-2 bg-blue-50 dark:bg-blue-900/20 rounded text-xs border border-blue-200 dark:border-blue-700">
                      <div className="flex items-center gap-2">
                        <span className={`font-semibold ${(chef as any).isCurrentlyOpen ? "text-green-600" : "text-red-600"}`}>
                          {(chef as any).isCurrentlyOpen ? "🟢 LIVE" : "🔴 SCHEDULED"}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {(chef as any).openingTime && (chef as any).closingTime ? formatSlotRange((chef as any).openingTime, (chef as any).closingTime) : "No schedule"}
                        </span>
                      </div>
                      {!((chef as any).isCurrentlyOpen) && (chef as any).nextOpeningTime && (
                        <p className="text-slate-600 dark:text-slate-300 mt-1">
                          Opens at: <span className="font-semibold">{formatTime12Hour((chef as any).nextOpeningTime)}</span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-xs mt-2 pt-2 border-t">
                    <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <Star className="w-3 h-3 fill-yellow-400 text-yellow-400" />
                      <span>{chef.rating}</span>
                      <span>·</span>
                      <span>{chef.reviewCount} reviews</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(chef)}
                        className="h-7 w-7 p-0"
                        data-testid={`button-edit-${chef.id}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeletingChef(chef)}
                        className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                        data-testid={`button-delete-${chef.id}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
            })}
          </div>
          
          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-6">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
              >
                Previous
              </Button>
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                  <Button
                    key={page}
                    variant={currentPage === page ? "default" : "outline"}
                    size="sm"
                    onClick={() => setCurrentPage(page)}
                    className="w-8 h-8 p-0"
                  >
                    {page}
                  </Button>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
              >
                Next
              </Button>
            </div>
          )}
          </>
        ) : (
          <Card>
            <CardContent className="text-center py-12">
              <p className="text-slate-600 dark:text-slate-400">No chefs found</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Add Chef Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Add New Chef</DialogTitle>
            <DialogDescription>Create a new chef or restaurant profile</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 overflow-y-auto flex-1">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                data-testid="input-chef-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                data-testid="input-chef-description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="image">Chef Image</Label>
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Input
                    id="image"
                    value={formData.image}
                    onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                    placeholder="https://... or /uploads/..."
                    data-testid="input-chef-image"
                    className="flex-1"
                  />
                  <ImageUploader
                    onImageUpload={(url) => setFormData({ ...formData, image: url })}
                    uploadType="logo"
                  />
                </div>
                {formData.image && (
                  <div className="flex gap-2">
                    <img
                      src={getImageUrl(formData.image)}
                      alt="Chef preview"
                      className="w-20 h-20 object-cover rounded-md border"
                      onError={handleImageError}
                    />
                    <div className="flex-1 text-xs text-gray-500 break-all pt-1">
                      {formData.image}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="category">Category</Label>
              <Select value={formData.categoryId} onValueChange={(value) => setFormData({ ...formData, categoryId: value })}>
                <SelectTrigger data-testid="select-chef-category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories?.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="rating">Rating</Label>
                <Input
                  id="rating"
                  value={formData.rating}
                  onChange={(e) => setFormData({ ...formData, rating: e.target.value })}
                  data-testid="input-chef-rating"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reviewCount">Review Count</Label>
                <Input
                  id="reviewCount"
                  type="number"
                  value={formData.reviewCount}
                  onChange={(e) => setFormData({ ...formData, reviewCount: parseInt(e.target.value) || 0 })}
                  data-testid="input-chef-reviews"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label className="text-base flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-green-600" />
                  Verified chef
                </Label>
                <p className="text-sm text-muted-foreground">Show &quot;Verified by Roti Hai&quot; badge to customers</p>
              </div>
              <Switch
                checked={(formData as any).isVerified === true}
                onCheckedChange={(checked) => setFormData({ ...formData, isVerified: checked })}
                data-testid="switch-chef-verified"
              />
            </div>

            <div className="space-y-2 border-t pt-4">
              <Label className="font-semibold text-gray-700">Ordering Capability</Label>
              <Select
                value={formData.fulfillmentMode || "both"}
                onValueChange={(v) => setFormData({ ...formData, fulfillmentMode: v as "instant" | "preorder" | "both" })}
              >
                <SelectTrigger data-testid="select-chef-fulfillment-mode">
                  <SelectValue placeholder="Select ordering capability" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="instant">⚡ Instant Only</SelectItem>
                  <SelectItem value="preorder">🕐 Pre-order Only</SelectItem>
                  <SelectItem value="both">⚡ Instant &amp; 🕐 Pre-order</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ── FSSAI & Compliance Section ─────────────────────────────────── */}
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-400">
                <ShieldCheck className="w-4 h-4" />
                FSSAI &amp; Compliance
              </Label>

              {/* FSSAI Number */}
              <div>
                <Label htmlFor="fssaiNumber" className="text-xs text-gray-600">
                  FSSAI Licence Number <span className="text-gray-400">(optional)</span>
                </Label>
                <Input
                  id="fssaiNumber"
                  value={formData.fssaiNumber}
                  onChange={(e) => setFormData({ ...formData, fssaiNumber: e.target.value })}
                  placeholder="e.g., 11224052000123"
                  className="text-sm"
                  data-testid="input-fssai-number"
                />
              </div>

              {/* Chef Type */}
              <div>
                <Label htmlFor="chefType" className="text-xs text-gray-600">Chef Type</Label>
                <Select
                  value={formData.chefType || ""}
                  onValueChange={(v) => setFormData({ ...formData, chefType: v })}
                >
                  <SelectTrigger data-testid="select-chef-type">
                    <SelectValue placeholder="Select type (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="home">
                      <span className="flex items-center gap-2"><Home className="h-3.5 w-3.5" /> Home Kitchen</span>
                    </SelectItem>
                    <SelectItem value="restaurant">
                      <span className="flex items-center gap-2"><Building2 className="h-3.5 w-3.5" /> Restaurant</span>
                    </SelectItem>
                    {extraBusinessTypes.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                    {hybridEnabled && formData.chefType && !["home", "restaurant", ...extraBusinessTypes].includes(formData.chefType) && (
                      <SelectItem value={formData.chefType} disabled>{formData.chefType}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              {/* Compliance Status + FSSAI Verified toggle */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-gray-600">Compliance Status</Label>
                  <Select
                    value={formData.complianceStatus}
                    onValueChange={(v) => setFormData({ ...formData, complianceStatus: v as "pending" | "verified" | "rejected" })}
                  >
                    <SelectTrigger data-testid="select-compliance-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">⏳ Pending</SelectItem>
                      <SelectItem value="verified">✅ Verified</SelectItem>
                      <SelectItem value="rejected">❌ Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col justify-end">
                  <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <div>
                      <p className="text-xs font-medium">FSSAI Verified</p>
                      <p className="text-xs text-muted-foreground">Licence confirmed</p>
                    </div>
                    <Switch
                      checked={formData.fssaiVerified}
                      onCheckedChange={(c) => setFormData({ ...formData, fssaiVerified: c })}
                      data-testid="switch-fssai-verified"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Chef Address & Location - Structured */}
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-2 font-semibold">
                <MapPin className="w-4 h-4" />
                Chef Restaurant Address
              </Label>

              {/* Row 1: Building/House Number and Street */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="addressBuilding" className="text-xs text-gray-600">
                    Building/House No
                  </Label>
                  <Input
                    id="addressBuilding"
                    value={formData.addressBuilding}
                    onChange={(e) => setFormData({ ...formData, addressBuilding: e.target.value })}
                    placeholder="e.g., 18/20"
                    className="text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="addressStreet" className="text-xs text-gray-600">
                    Street/Colony
                  </Label>
                  <Input
                    id="addressStreet"
                    value={formData.addressStreet}
                    onChange={(e) => setFormData({ ...formData, addressStreet: e.target.value })}
                    placeholder="e.g., Liguardo"
                    className="text-sm"
                  />
                </div>
              </div>

              {/* Row 2: Area (Critical for validation) */}
              <div>
                <Label htmlFor="addressArea" className="text-xs font-semibold text-red-600 dark:text-red-400">
                  🔴 Area/Locality * (REQUIRED - Filters chefs for users)
                </Label>
                {deliveryAreas.length > 0 ? (
                  <Select value={formData.addressArea} onValueChange={(value) => setFormData({ ...formData, addressArea: value })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select area" />
                    </SelectTrigger>
                    <SelectContent>
                      {deliveryAreas.map((area) => (
                        <SelectItem key={area} value={area}>
                          {area}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="addressArea"
                    value={formData.addressArea}
                    onChange={(e) => handleAddressChange("addressArea", e.target.value)}
                    placeholder="e.g., Kurla West, Mahim, Andheri East"
                    className={`text-sm ${!formData.addressArea.trim() ? 'border-red-300 dark:border-red-700' : ''}`}
                    disabled={isGeocodingAddress}
                  />
                )}
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5 font-medium">
                  ⚠️ This area will be used to show chefs only to customers in this zone
                </p>
              </div>

              {/* Row 3: City and Pincode */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="addressCity" className="text-xs text-gray-600">
                    City
                  </Label>
                  <Input
                    id="addressCity"
                    value={formData.addressCity}
                    onChange={(e) => setFormData({ ...formData, addressCity: e.target.value })}
                    placeholder="Mumbai"
                    className="text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="addressPincode" className="text-xs text-gray-600">
                    Pincode
                  </Label>
                  <Input
                    id="addressPincode"
                    value={formData.addressPincode}
                    onChange={(e) => handleAddressChange("addressPincode", e.target.value)}
                    placeholder="e.g., 400070"
                    className="text-sm"
                    disabled={isGeocodingAddress}
                  />
                </div>
              </div>

              {/* Max Delivery Distance */}
              <div>
                <Label htmlFor="maxDeliveryDistanceKm" className="text-xs text-gray-600">
                  Max Delivery Distance (km)
                </Label>
                <Input
                  id="maxDeliveryDistanceKm"
                  type="number"
                  min="1"
                  max="20"
                  value={(formData as any).maxDeliveryDistanceKm || 5}
                  onChange={(e) => setFormData({ ...formData, maxDeliveryDistanceKm: parseInt(e.target.value) || 5 })}
                  placeholder="5"
                  className="text-sm"
                />
              </div>

              {/* Free Delivery Threshold */}
              <div>
                <Label htmlFor="freeDeliveryThreshold" className="text-xs text-gray-600">
                  Free Delivery Above (₹)
                </Label>
                <Input
                  id="freeDeliveryThreshold"
                  type="number"
                  min="0"
                  value={(formData as any).freeDeliveryThreshold ?? 200}
                  onChange={(e) => setFormData({ ...formData, freeDeliveryThreshold: parseInt(e.target.value) || 0 })}
                  placeholder="200"
                  className="text-sm"
                  data-testid="input-free-delivery-threshold"
                />
                <p className="text-xs text-gray-500 mt-1">Chef-specific minimum order for free delivery. Effective threshold = MAX(this value, slab minimum).</p>
              </div>

              {/* Service Pincodes - NEW FIELD */}
              <div>
                <Label htmlFor="servicePincodes" className="text-xs text-gray-600">
                  Service Pincodes <span className="text-gray-500">(comma-separated, optional)</span>
                </Label>
                <Input
                  id="servicePincodes"
                  value={servicePincodesInput}
                  onChange={(e) => {
                    const inputValue = e.target.value;
                    setServicePincodesInput(inputValue);

                    // Parse and validate only complete pincodes
                    const pincodes = inputValue
                      .split(",")
                      .map(p => p.trim())
                      .filter(p => /^\d{5,6}$/.test(p));

                    // Update formData only with validated pincodes
                    setFormData({ ...formData, servicePincodes: pincodes.length > 0 ? pincodes : null });
                  }}
                  placeholder="e.g., 400070, 400086, 400025"
                  className="text-sm"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Chef will only accept orders from these pincodes. Leave empty to serve all pincodes.
                </p>
              </div>

              {/* Geocoding status/error */}
              {isGeocodingAddress && (
                <div className="flex items-center gap-2 text-sm text-blue-600">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Finding location...
                </div>
              )}

              {geocodeError && (
                <div className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 p-2 rounded">
                  {geocodeError}
                </div>
              )}

              {/* ✅ Auto Schedule Configuration Section - NEW */}
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-md p-4 space-y-4">
                <div>
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-100 mb-3">
                    ⏰ Auto Schedule Configuration (Optional)
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-200 mb-3">
                    Enable automatic opening/closing based on time. Leave disabled to keep restaurant always open (when isActive=true).
                  </p>

                  {/* Enable/Disable Toggle */}
                  <div className="flex items-center gap-3 mb-3">
                    <Switch
                      id="autoScheduleEnabled"
                      checked={(formData as any).autoScheduleEnabled || false}
                      onCheckedChange={(checked) => setFormData({ ...formData, autoScheduleEnabled: checked })}
                    />
                    <Label htmlFor="autoScheduleEnabled" className="text-sm font-medium">
                      Enable Auto Schedule
                    </Label>
                  </div>

                  {/* Opening Time - Only show if enabled */}
                  {(formData as any).autoScheduleEnabled && (
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div>
                        <Label htmlFor="openingTime" className="text-xs text-amber-800 dark:text-amber-200">
                          Opening Time (HH:mm)
                        </Label>
                        <Input
                          id="openingTime"
                          type="time"
                          value={(formData as any).openingTime || ""}
                          onChange={(e) => {
                            const time = e.target.value;
                            setFormData({ ...formData, openingTime: time });
                          }}
                          className="text-sm"
                          placeholder="09:00"
                        />
                        <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">e.g., 09:00 for 9 AM</p>
                      </div>
                      <div>
                        <Label htmlFor="closingTime" className="text-xs text-amber-800 dark:text-amber-200">
                          Closing Time (HH:mm)
                        </Label>
                        <Input
                          id="closingTime"
                          type="time"
                          value={(formData as any).closingTime || ""}
                          onChange={(e) => {
                            const time = e.target.value;
                            setFormData({ ...formData, closingTime: time });
                          }}
                          className="text-sm"
                          placeholder="22:00"
                        />
                        <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">e.g., 22:00 for 10 PM</p>
                      </div>
                    </div>
                  )}

                  {(formData as any).autoScheduleEnabled && (
                    <div className="bg-white dark:bg-slate-800 rounded p-2 mt-3 text-xs text-amber-800 dark:text-amber-200">
                      <p>
                        <strong>Support for overnight schedules:</strong> Opening time can be later than closing time. 
                        For example, 20:00 - 04:00 means open from 8 PM to 4 AM the next day.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Pre-order Configuration Section */}
              <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 rounded-md p-3 space-y-3">
                <p className="text-xs font-semibold text-purple-900 dark:text-purple-100 flex items-center gap-2">
                  <Calendar className="w-4 h-4" /> Pre-order Settings
                </p>
                <div className="grid grid-cols-2 gap-4">
                  {/* Lunch Pre-order */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="lunchEnabled"
                        checked={(formData as any).lunchEnabled}
                        onCheckedChange={(checked) => setFormData({ ...formData, lunchEnabled: checked })}
                      />
                      <Label htmlFor="lunchEnabled" className="text-sm font-medium">Enable Lunch</Label>
                    </div>
                    {(formData as any).lunchEnabled && (
                      <div>
                        <Label htmlFor="lunchMinNoticeHours" className="text-xs text-slate-500">Notice Period (Hours)</Label>
                        <Input
                          id="lunchMinNoticeHours"
                          type="number"
                          min="0"
                          value={(formData as any).lunchMinNoticeHours}
                          onChange={(e) => setFormData({ ...formData, lunchMinNoticeHours: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                    )}
                  </div>
                  
                  {/* Dinner Pre-order */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="dinnerEnabled"
                        checked={(formData as any).dinnerEnabled}
                        onCheckedChange={(checked) => setFormData({ ...formData, dinnerEnabled: checked })}
                      />
                      <Label htmlFor="dinnerEnabled" className="text-sm font-medium">Enable Dinner</Label>
                    </div>
                    {(formData as any).dinnerEnabled && (
                      <div>
                        <Label htmlFor="dinnerMinNoticeHours" className="text-xs text-slate-500">Notice Period (Hours)</Label>
                        <Input
                          id="dinnerMinNoticeHours"
                          type="number"
                          min="0"
                          value={(formData as any).dinnerMinNoticeHours}
                          onChange={(e) => setFormData({ ...formData, dinnerMinNoticeHours: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Manual Coordinate Validation Section - ALWAYS VISIBLE */}
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-md p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-blue-900 dark:text-blue-100">
                    📍 Location Coordinates
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleAddressChange("addressArea", formData.addressArea || "")}
                    disabled={!formData.addressArea || !formData.addressPincode || isGeocodingAddress}
                    className="h-7 text-xs"
                  >
                    {isGeocodingAddress ? (
                      <>
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        Validating...
                      </>
                    ) : (
                      "🔍 Validate Address"
                    )}
                  </Button>
                </div>


                {/* Manual Coordinate Input Fields - ALWAYS VISIBLE */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="latitude" className="text-xs text-blue-800 dark:text-blue-200">
                      Latitude *
                    </Label>
                    <Input
                      id="latitude"
                      type="number"
                      step="0.000001"
                      value={formData.latitude}
                      onChange={(e) => setFormData({ ...formData, latitude: parseFloat(e.target.value) || 0 })}
                      className="text-xs h-8"
                      placeholder="e.g., 19.0728"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="longitude" className="text-xs text-blue-800 dark:text-blue-200">
                      Longitude *
                    </Label>
                    <Input
                      id="longitude"
                      type="number"
                      step="0.000001"
                      value={formData.longitude}
                      onChange={(e) => setFormData({ ...formData, longitude: parseFloat(e.target.value) || 0 })}
                      className="text-xs h-8"
                      placeholder="e.g., 72.8826"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    💡 <strong>How to use:</strong>
                  </p>
                  <ol className="text-xs text-blue-700 dark:text-blue-300 list-decimal list-inside space-y-0.5">
                    <li>Enter Area + Pincode above</li>
                    <li>Click "Validate Address" to auto-fill coordinates</li>
                    <li>If not accurate, get exact coordinates from Google Maps and paste here</li>
                  </ol>
                  <p className="text-xs text-blue-700 dark:text-blue-300 mt-2">
                    📏 Delivery zone: {(formData as any).maxDeliveryDistanceKm || 5}km from this location
                  </p>
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={createChefMutation.isPending}
              data-testid="button-save-chef"
            >
              {createChefMutation.isPending ? "Creating..." : "Create Chef"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Chef Dialog */}
      <Dialog open={!!editingChef} onOpenChange={() => setEditingChef(null)}>
        <DialogContent className="max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Edit Chef</DialogTitle>
            <DialogDescription>Update chef information</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 overflow-y-auto flex-1">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Name</Label>
              <Input
                id="edit-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                data-testid="input-edit-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-description">Description</Label>
              <Input
                id="edit-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                data-testid="input-edit-description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-image">Image URL</Label>
              <div className="flex gap-2">
                <Input
                  id="edit-image"
                  value={formData.image}
                  onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                  placeholder="https://... or /uploads/..."
                  data-testid="input-edit-image"
                  className="flex-1"
                />
                <ImageUploader
                  onImageUpload={(url) => setFormData({ ...formData, image: url })}
                  uploadType="logo"
                />
              </div>
              {formData.image && (
                <div className="flex gap-2">
                  <img
                    src={getImageUrl(formData.image)}
                    alt="Chef preview"
                    className="w-20 h-20 object-cover rounded-md border"
                    onError={handleImageError}
                  />
                  <div className="flex-1 text-xs text-gray-500 break-all pt-1">
                    {formData.image}
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-category">Category</Label>
              <Select value={formData.categoryId} onValueChange={(value) => setFormData({ ...formData, categoryId: value })}>
                <SelectTrigger data-testid="select-edit-category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories?.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-rating">Rating</Label>
                <Input
                  id="edit-rating"
                  value={formData.rating}
                  onChange={(e) => setFormData({ ...formData, rating: e.target.value })}
                  data-testid="input-edit-rating"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-reviewCount">Review Count</Label>
                <Input
                  id="edit-reviewCount"
                  type="number"
                  value={formData.reviewCount}
                  onChange={(e) => setFormData({ ...formData, reviewCount: parseInt(e.target.value) || 0 })}
                  data-testid="input-edit-reviews"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label className="text-base flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-green-600" />
                  Verified chef
                </Label>
                <p className="text-sm text-muted-foreground">Show &quot;Verified by Roti Hai&quot; badge to customers</p>
              </div>
              <Switch
                checked={(formData as any).isVerified === true}
                onCheckedChange={(checked) => setFormData({ ...formData, isVerified: checked })}
                data-testid="switch-edit-chef-verified"
              />
            </div>

            <div className="space-y-2 border-t pt-4">
              <Label className="font-semibold text-gray-700">Ordering Capability</Label>
              <Select
                value={formData.fulfillmentMode || "both"}
                onValueChange={(v) => setFormData({ ...formData, fulfillmentMode: v as "instant" | "preorder" | "both" })}
              >
                <SelectTrigger data-testid="select-edit-fulfillment-mode">
                  <SelectValue placeholder="Select ordering capability" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="instant">⚡ Instant Only</SelectItem>
                  <SelectItem value="preorder">🕐 Pre-order Only</SelectItem>
                  <SelectItem value="both">⚡ Instant &amp; 🕐 Pre-order</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ── FSSAI & Compliance Section (Edit) ──────────────────────────── */}
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-400">
                <ShieldCheck className="w-4 h-4" />
                FSSAI &amp; Compliance
              </Label>

              <div>
                <Label htmlFor="edit-fssaiNumber" className="text-xs text-gray-600">
                  FSSAI Licence Number <span className="text-gray-400">(optional)</span>
                </Label>
                <Input
                  id="edit-fssaiNumber"
                  value={formData.fssaiNumber}
                  onChange={(e) => setFormData({ ...formData, fssaiNumber: e.target.value })}
                  placeholder="e.g., 11224052000123"
                  className="text-sm"
                  data-testid="input-edit-fssai-number"
                />
              </div>

              <div>
                <Label htmlFor="edit-chefType" className="text-xs text-gray-600">Chef Type</Label>
                <Select
                  value={formData.chefType || ""}
                  onValueChange={(v) => setFormData({ ...formData, chefType: v })}
                >
                  <SelectTrigger data-testid="select-edit-chef-type">
                    <SelectValue placeholder="Select type (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="home">
                      <span className="flex items-center gap-2"><Home className="h-3.5 w-3.5" /> Home Kitchen</span>
                    </SelectItem>
                    <SelectItem value="restaurant">
                      <span className="flex items-center gap-2"><Building2 className="h-3.5 w-3.5" /> Restaurant</span>
                    </SelectItem>
                    {extraBusinessTypes.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                    {hybridEnabled && formData.chefType && !["home", "restaurant", ...extraBusinessTypes].includes(formData.chefType) && (
                      <SelectItem value={formData.chefType} disabled>{formData.chefType}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-gray-600">Compliance Status</Label>
                  <Select
                    value={formData.complianceStatus}
                    onValueChange={(v) => setFormData({ ...formData, complianceStatus: v as "pending" | "verified" | "rejected" })}
                  >
                    <SelectTrigger data-testid="select-edit-compliance-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">⏳ Pending</SelectItem>
                      <SelectItem value="verified">✅ Verified</SelectItem>
                      <SelectItem value="rejected">❌ Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col justify-end">
                  <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <div>
                      <p className="text-xs font-medium">FSSAI Verified</p>
                      <p className="text-xs text-muted-foreground">Licence confirmed</p>
                    </div>
                    <Switch
                      checked={formData.fssaiVerified}
                      onCheckedChange={(c) => setFormData({ ...formData, fssaiVerified: c })}
                      data-testid="switch-edit-fssai-verified"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Chef Address & Location - Structured */}
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-2 font-semibold">
                <MapPin className="w-4 h-4" />
                Chef Restaurant Address
              </Label>

              {/* Row 1: Building/House Number and Street */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="edit-addressBuilding" className="text-xs text-gray-600">
                    Building/House No
                  </Label>
                  <Input
                    id="edit-addressBuilding"
                    value={formData.addressBuilding}
                    onChange={(e) => setFormData({ ...formData, addressBuilding: e.target.value })}
                    placeholder="e.g., 18/20"
                    className="text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="edit-addressStreet" className="text-xs text-gray-600">
                    Street/Colony
                  </Label>
                  <Input
                    id="edit-addressStreet"
                    value={formData.addressStreet}
                    onChange={(e) => setFormData({ ...formData, addressStreet: e.target.value })}
                    placeholder="e.g., Liguardo"
                    className="text-sm"
                  />
                </div>
              </div>

              {/* Row 2: Area (Critical for validation) */}
              <div>
                <Label htmlFor="edit-addressArea" className="text-xs font-semibold text-red-600 dark:text-red-400">
                  🔴 Area/Locality * (REQUIRED - Filters chefs for users)
                </Label>
                {deliveryAreas.length > 0 ? (
                  <Select value={formData.addressArea} onValueChange={(value) => setFormData({ ...formData, addressArea: value })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select area" />
                    </SelectTrigger>
                    <SelectContent>
                      {deliveryAreas.map((area) => (
                        <SelectItem key={area} value={area}>
                          {area}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="edit-addressArea"
                    value={formData.addressArea}
                    onChange={(e) => handleAddressChange("addressArea", e.target.value)}
                    placeholder="e.g., Kurla West, Mahim, Andheri East"
                    className={`text-sm ${!formData.addressArea.trim() ? 'border-red-300 dark:border-red-700' : ''}`}
                    disabled={isGeocodingAddress}
                  />
                )}
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5 font-medium">
                  ⚠️ This area will be used to show chefs only to customers in this zone
                </p>
              </div>

              {/* Row 3: City and Pincode */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="edit-addressCity" className="text-xs text-gray-600">
                    City
                  </Label>
                  <Input
                    id="edit-addressCity"
                    value={formData.addressCity}
                    onChange={(e) => setFormData({ ...formData, addressCity: e.target.value })}
                    placeholder="Mumbai"
                    className="text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="edit-addressPincode" className="text-xs text-gray-600">
                    Pincode
                  </Label>
                  <Input
                    id="edit-addressPincode"
                    value={formData.addressPincode}
                    onChange={(e) => setFormData({ ...formData, addressPincode: e.target.value })}
                    placeholder="e.g., 400070"
                    className="text-sm"
                  />
                </div>
              </div>

              {/* Max Delivery Distance */}
              <div>
                <Label htmlFor="edit-maxDeliveryDistanceKm" className="text-xs text-gray-600">
                  Max Delivery Distance (km)
                </Label>
                <Input
                  id="edit-maxDeliveryDistanceKm"
                  type="number"
                  min="1"
                  max="20"
                  value={(formData as any).maxDeliveryDistanceKm || 5}
                  onChange={(e) => setFormData({ ...formData, maxDeliveryDistanceKm: parseInt(e.target.value) || 5 })}
                  placeholder="5"
                  className="text-sm"
                />
              </div>

              {/* Free Delivery Threshold */}
              <div>
                <Label htmlFor="edit-freeDeliveryThreshold" className="text-xs text-gray-600">
                  Free Delivery Above (₹)
                </Label>
                <Input
                  id="edit-freeDeliveryThreshold"
                  type="number"
                  min="0"
                  value={(formData as any).freeDeliveryThreshold ?? 200}
                  onChange={(e) => setFormData({ ...formData, freeDeliveryThreshold: parseInt(e.target.value) || 0 })}
                  placeholder="200"
                  className="text-sm"
                  data-testid="input-edit-free-delivery-threshold"
                />
                <p className="text-xs text-gray-500 mt-1">Chef-specific minimum order for free delivery. Effective threshold = MAX(this value, slab minimum).</p>
              </div>

              {/* Service Pincodes - NEW FIELD */}
              <div>
                <Label htmlFor="edit-servicePincodes" className="text-xs text-gray-600">
                  Service Pincodes <span className="text-gray-500">(comma-separated, optional)</span>
                </Label>
                <Input
                  id="edit-servicePincodes"
                  value={servicePincodesInput}
                  onChange={(e) => {
                    const inputValue = e.target.value;
                    setServicePincodesInput(inputValue);

                    // Parse and validate only complete pincodes
                    const pincodes = inputValue
                      .split(",")
                      .map(p => p.trim())
                      .filter(p => /^\d{5,6}$/.test(p));

                    // Update formData only with validated pincodes
                    setFormData({ ...formData, servicePincodes: pincodes.length > 0 ? pincodes : null });
                  }}
                  placeholder="e.g., 400070, 400086, 400025"
                  className="text-sm"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Chef will only accept orders from these pincodes. Leave empty to serve all pincodes.
                </p>
              </div>

              {hybridEnabled && editingChef && <EffectiveHotelDelivery key={editingChef.id} chefId={editingChef.id}
                canApprove={hybridDelivery.canApprove} policyKey={`${vendorPolicy?.version ?? 0}:${businessPolicy?.version ?? 0}`} />}

              {hybridEnabled && editingChef && (
                savedChefType === "restaurant" && (vendorPolicy || (editableBusinessType && businessConfig)) ? (
                  <VendorDeliveryPolicy
                    key={`${editingChef.id}:${vendorPolicy?.version ?? 0}`}
                    chefId={editingChef.id}
                    maxDistance={savedMaxDeliveryDistance}
                    allowedModes={businessConfig?.allowedModes ?? []}
                    platformRiderEligible={businessConfig?.platformRiderEligible ?? false}
                    payoutPolicies={hybridPolicies.filter((policy) => policy.kind === "hotelPayout")}
                    current={vendorPolicy}
                    canWrite={hybridDelivery.canWrite}
                    canApprove={hybridDelivery.canApprove}
                    profileChanged={profileChanged}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {savedChefType === "restaurant"
                      ? "Configure the restaurant business-type policy in Delivery Settings to add hotel delivery options."
                      : "Platform delivery only."}
                  </p>
                )
              )}

              {/* Geocoding status/error */}
              {isGeocodingAddress && (
                <div className="flex items-center gap-2 text-sm text-blue-600">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Finding location...
                </div>
              )}

              {geocodeError && (
                <div className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 p-2 rounded">
                  {geocodeError}
                </div>
              )}

              {/* ✅ Manual Assignment Configuration Section - NEW */}
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-md p-4 space-y-4 mb-4">
                <div>
                  <p className="text-sm font-semibold text-blue-900 dark:text-blue-100 mb-3">
                    👨‍🍳 Order Reassignment
                  </p>
                  <p className="text-xs text-blue-800 dark:text-blue-200 mb-3">
                    Allow admin to manually reassign orders to this chef (used when another chef rejects an order).
                  </p>
                  <div className="flex items-center gap-3">
                    <Switch
                      id="edit-allowManualOrderAssignment"
                      checked={(formData as any).allowManualOrderAssignment || false}
                      onCheckedChange={(checked) => setFormData({ ...formData, allowManualOrderAssignment: checked })}
                    />
                    <Label htmlFor="edit-allowManualOrderAssignment" className="text-sm font-medium">
                      Allow Manual Order Assignment
                    </Label>
                  </div>
                </div>
              </div>

              {/* ✅ Auto Schedule Configuration Section - NEW */}
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-md p-4 space-y-4">
                <div>
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-100 mb-3">
                    ⏰ Auto Schedule Configuration (Optional)
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-200 mb-3">
                    Enable automatic opening/closing based on time. Leave disabled to keep restaurant always open (when isActive=true).
                  </p>

                  {/* Enable/Disable Toggle */}
                  <div className="flex items-center gap-3 mb-3">
                    <Switch
                      id="edit-autoScheduleEnabled"
                      checked={(formData as any).autoScheduleEnabled || false}
                      onCheckedChange={(checked) => setFormData({ ...formData, autoScheduleEnabled: checked })}
                    />
                    <Label htmlFor="edit-autoScheduleEnabled" className="text-sm font-medium">
                      Enable Auto Schedule
                    </Label>
                  </div>

                  {/* Opening Time - Only show if enabled */}
                  {(formData as any).autoScheduleEnabled && (
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div>
                        <Label htmlFor="edit-openingTime" className="text-xs text-amber-800 dark:text-amber-200">
                          Opening Time (HH:mm)
                        </Label>
                        <Input
                          id="edit-openingTime"
                          type="time"
                          value={(formData as any).openingTime || ""}
                          onChange={(e) => {
                            const time = e.target.value;
                            setFormData({ ...formData, openingTime: time });
                          }}
                          className="text-sm"
                          placeholder="09:00"
                        />
                        <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">e.g., 09:00 for 9 AM</p>
                      </div>
                      <div>
                        <Label htmlFor="edit-closingTime" className="text-xs text-amber-800 dark:text-amber-200">
                          Closing Time (HH:mm)
                        </Label>
                        <Input
                          id="edit-closingTime"
                          type="time"
                          value={(formData as any).closingTime || ""}
                          onChange={(e) => {
                            const time = e.target.value;
                            setFormData({ ...formData, closingTime: time });
                          }}
                          className="text-sm"
                          placeholder="22:00"
                        />
                        <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">e.g., 22:00 for 10 PM</p>
                      </div>
                    </div>
                  )}

                  {(formData as any).autoScheduleEnabled && (
                    <div className="bg-white dark:bg-slate-800 rounded p-2 mt-3 text-xs text-amber-800 dark:text-amber-200">
                      <p>
                        <strong>Support for overnight schedules:</strong> Opening time can be later than closing time. 
                        For example, 20:00 - 04:00 means open from 8 PM to 4 AM the next day.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Pre-order Configuration Section (Edit) */}
              <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 rounded-md p-3 space-y-3">
                <p className="text-xs font-semibold text-purple-900 dark:text-purple-100 flex items-center gap-2">
                  <Calendar className="w-4 h-4" /> Pre-order Settings
                </p>
                <div className="grid grid-cols-2 gap-4">
                  {/* Lunch Pre-order */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="edit-lunchEnabled"
                        checked={(formData as any).lunchEnabled}
                        onCheckedChange={(checked) => setFormData({ ...formData, lunchEnabled: checked })}
                      />
                      <Label htmlFor="edit-lunchEnabled" className="text-sm font-medium">Enable Lunch</Label>
                    </div>
                    {(formData as any).lunchEnabled && (
                      <div>
                        <Label htmlFor="edit-lunchMinNoticeHours" className="text-xs text-slate-500">Notice Period (Hours)</Label>
                        <Input
                          id="edit-lunchMinNoticeHours"
                          type="number"
                          min="0"
                          value={(formData as any).lunchMinNoticeHours}
                          onChange={(e) => setFormData({ ...formData, lunchMinNoticeHours: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                    )}
                  </div>
                  
                  {/* Dinner Pre-order */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="edit-dinnerEnabled"
                        checked={(formData as any).dinnerEnabled}
                        onCheckedChange={(checked) => setFormData({ ...formData, dinnerEnabled: checked })}
                      />
                      <Label htmlFor="edit-dinnerEnabled" className="text-sm font-medium">Enable Dinner</Label>
                    </div>
                    {(formData as any).dinnerEnabled && (
                      <div>
                        <Label htmlFor="edit-dinnerMinNoticeHours" className="text-xs text-slate-500">Notice Period (Hours)</Label>
                        <Input
                          id="edit-dinnerMinNoticeHours"
                          type="number"
                          min="0"
                          value={(formData as any).dinnerMinNoticeHours}
                          onChange={(e) => setFormData({ ...formData, dinnerMinNoticeHours: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Manual Coordinate Validation Section - ALWAYS VISIBLE */}
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-md p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-blue-900 dark:text-blue-100">
                    📍 Location Coordinates
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleAddressChange("addressArea", formData.addressArea || "")}
                    disabled={!formData.addressArea || !formData.addressPincode || isGeocodingAddress}
                    className="h-7 text-xs"
                  >
                    {isGeocodingAddress ? (
                      <>
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        Validating...
                      </>
                    ) : (
                      "🔍 Validate Address"
                    )}
                  </Button>
                </div>

                {/* Manual Coordinate Input Fields - ALWAYS VISIBLE */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="edit-latitude" className="text-xs text-blue-800 dark:text-blue-200">
                      Latitude *
                    </Label>
                    <Input
                      id="edit-latitude"
                      type="number"
                      step="0.000001"
                      value={formData.latitude}
                      onChange={(e) => setFormData({ ...formData, latitude: parseFloat(e.target.value) || 0 })}
                      className="text-xs h-8"
                      placeholder="e.g., 19.0728"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="edit-longitude" className="text-xs text-blue-800 dark:text-blue-200">
                      Longitude *
                    </Label>
                    <Input
                      id="edit-longitude"
                      type="number"
                      step="0.000001"
                      value={formData.longitude}
                      onChange={(e) => setFormData({ ...formData, longitude: parseFloat(e.target.value) || 0 })}
                      className="text-xs h-8"
                      placeholder="e.g., 72.8826"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    💡 <strong>How to use:</strong>
                  </p>
                  <ol className="text-xs text-blue-700 dark:text-blue-300 list-decimal list-inside space-y-0.5">
                    <li>Enter Area + Pincode above</li>
                    <li>Click "Validate Address" to auto-fill coordinates</li>
                    <li>If not accurate, get exact coordinates from Google Maps and paste here</li>
                  </ol>
                  <p className="text-xs text-blue-700 dark:text-blue-300 mt-2">
                    📏 Delivery zone: {(formData as any).maxDeliveryDistanceKm || 5}km from this location
                  </p>
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingChef(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleUpdate}
              disabled={updateChefMutation.isPending}
              data-testid="button-update-chef"
            >
              {updateChefMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Chef Confirmation Dialog */}
      <Dialog open={!!deletingChef} onOpenChange={() => setDeletingChef(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Chef</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete {deletingChef?.name}? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingChef(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleteChefMutation.isPending}
              data-testid="button-confirm-delete-chef"
            >
              {deleteChefMutation.isPending ? "Deleting..." : "Delete Chef"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
