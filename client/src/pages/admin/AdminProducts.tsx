import { useAdminCapability } from "@/hooks/useAdminAuth";
import { catalogVocabulary, preparationKeys, type CatalogMetadataInput } from '@shared/catalogMetadata';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {discountedUnitPricePaise} from '@shared/billing';
import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { Product, Category, Chef } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { Plus, Pencil, Trash2, Grid3x3, List, UtensilsCrossed } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertProductSchema, type ProductVariant } from "@shared/schema";
import { ImageUploader } from "@/components/ImageUploader";
import { getImageUrl, handleImageError } from "@/lib/imageUrl";
import { fetchAPI, fetchPost, fetchPatch, fetchDelete } from "@/lib/fetchClient";
import { VariantManagerDialog } from "@/components/admin/VariantManagerDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function AdminProducts() {
  const canCreate = useAdminCapability("catalog.create");
  const canEdit = useAdminCapability("catalog.edit");
  const canDelete = useAdminCapability("catalog.delete");
  const { toast } = useToast();
  const { admin } = useAdminAuth();
  const [metadataDraft, setMetadataDraft] = useState<CatalogMetadataInput>({});
  const [metadataDirty, setMetadataDirty] = useState(false);
  const [metadataClear, setMetadataClear] = useState(false);
  const [reviewOnSave, setReviewOnSave] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const { data: scopeVariants, isError: scopeError } = useQuery<ProductVariant[]>({
    queryKey: ["/api/admin", "products", editingProduct?.id, "variants", "metadata-scope"],
    enabled: !!editingProduct?.hasVariants && isDialogOpen,
    queryFn: async () => {
      const response = await fetchAPI(`/api/admin/products/${editingProduct!.id}/variants`);
      if (!response.ok) throw new Error('Cannot load recipe scope');
      return response.json();
    },
  });


  const [viewMode, setViewMode] = useState<"grid" | "table">("table");
  
  // 🆕 Variant management state
  const [isVariantManagerOpen, setIsVariantManagerOpen] = useState(false);
  const [pendingVariants, setPendingVariants] = useState<any[]>([]);
  const [variantsDirty, setVariantsDirty] = useState(false);
  const [productMode, setProductMode] = useState<"single" | "variants">("single");
  const hydratedVariantProduct = useRef<string | null>(null);
  useEffect(() => {
    if (editingProduct?.hasVariants && scopeVariants && hydratedVariantProduct.current !== editingProduct.id) {
      setPendingVariants(scopeVariants);
      hydratedVariantProduct.current = editingProduct.id;
    }
  }, [editingProduct?.id, editingProduct?.hasVariants, scopeVariants]);

  
  // Search and filter states
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [chefFilter, setChefFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "price" | "stock">("name");

  const { data: products, isLoading } = useQuery<Product[]>({
    queryKey: ["/api/admin", "products"],
    queryFn: async () => {
      const response = await fetchAPI("/api/admin/products");
      if (!response.ok) throw new Error("Failed to fetch products");
      return response.json();
    },
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["/api/admin", "categories"],
    queryFn: async () => {
      const response = await fetchAPI("/api/admin/categories");
      if (!response.ok) throw new Error("Failed to fetch categories");
      return response.json();
    },
  });

  const { data: chefs } = useQuery<Chef[]>({
    queryKey: ["/api/admin", "chefs"],
    queryFn: async () => {
      const response = await fetchAPI("/api/admin/products/chef-options");
      if (!response.ok) throw new Error("Failed to fetch chefs");
      return response.json();
    },
  });

  const form = useForm<any>({
    resolver: zodResolver(insertProductSchema),
    defaultValues: {
      name: "",
      description: "",
      hotelPrice: 0,
      price: 0,
      image: "",
      categoryId: "",
      isVeg: true,
      isCustomizable: false,
      chefId: "",
      isAvailable: true,
      stockQuantity: 100,
      lowStockThreshold: 20,
      offerPercentage: 0,
      section: "",
      sectionOrder: 0,
      sortOrder: 0,
      fulfillmentMode: "inherit",
      hasVariants: false, // 🆕
    },
  });

  // Watch for form errors
  useEffect(() => {
    if (Object.keys(form.formState.errors).length > 0) {
      console.warn("❌ Form validation errors:", form.formState.errors);
    }
  }, [form.formState.errors]);

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetchPost("/api/admin/products", data);
      if (!response.ok) {
        const errorText = await response.text();
        console.error("Product creation failed", response.status);
        throw new Error(`Failed to create product: ${response.status}`);
      }
      const result = await response.json();
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "products"] });
      toast({ title: "Product created", description: "Product has been created successfully" });
      setIsDialogOpen(false);
      form.reset();
    },
    onError: () => {
      toast({ title: "Creation failed", description: "Failed to create product", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const response = await fetchPatch(`/api/admin/products/${id}`, data);
      if (!response.ok) {
        const errorText = await response.text();
        console.error("Product update failed", response.status);
        throw new Error((() => { try { return JSON.parse(errorText).message; } catch { return `Failed to update product: ${response.status}`; } })());
      }
      const result = await response.json();
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "products"] });
      toast({ title: "Product updated", description: "Product has been updated successfully" });
      setIsDialogOpen(false);
      setEditingProduct(null);
      form.reset();
    },
    onError: (error: any) => {
      console.error("❌ UPDATE ERROR:", error);
      toast({ title: "Update failed", description: error.message || "Failed to update product", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetchDelete(`/api/admin/products/${id}`);
      if (!response.ok) throw new Error("Failed to delete product");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "products"] });
      toast({ title: "Product deleted", description: "Product has been deleted successfully" });
    },
  });

  const toggleAvailabilityMutation = useMutation({
    mutationFn: async ({ id, isAvailable }: { id: string; isAvailable: boolean }) => {
      const response = await fetchPatch(`/api/admin/products/${id}`, { isAvailable });
      if (!response.ok) throw new Error("Failed to update availability");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "products"] });
      toast({ title: "Availability updated", description: "Product availability has been updated" });
    },
  });

  const handleEdit = (product: Product & { variants?: ProductVariant[] }) => {
    hydratedVariantProduct.current = null;
    setVariantsDirty(false);
    setEditingProduct(product);
    const m = product.catalogMetadata;
    setMetadataDraft(m ? { schemaVersion: 1, discovery: m.discovery, defaultPreparation: m.defaultPreparation, scope: m.scope, evidenceBasis: m.evidenceBasis } : {});
    setMetadataDirty(false); setMetadataClear(false); setReviewOnSave(false);
    setProductMode(product.hasVariants ? "variants" : "single");
    
    // 🆕 Load variants if editing a variant product
    if (product.hasVariants && product.variants) {
      setPendingVariants(product.variants);
    } else {
      setPendingVariants([]);
    }
    
    form.reset({
      ...product,
      catalogMetadata: undefined,
      chefId: product.chefId || "none",
      stockQuantity: product.stockQuantity ?? 100,
      lowStockThreshold: product.lowStockThreshold ?? 20,
      offerPercentage: product.offerPercentage || 0,
      hotelPrice: product.hotelPrice || 0,
      section: product.section || "",
      sectionOrder: product.sectionOrder ?? 0,
      sortOrder: product.sortOrder ?? 0,
      fulfillmentMode: product.fulfillmentMode || "inherit",
      hasVariants: product.hasVariants || false, // 🆕
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = async (data: any) => {
    console.log("📋 Product mode:", productMode);
    
    // Ensure chefId is null if it's "none" before submitting
    // Ensure hotelPrice is a number
    const processedData = {
      ...data,
      chefId: data.chefId === "none" ? null : data.chefId,
      hotelPrice: parseInt(data.hotelPrice) || 0,
      price: parseInt(data.price) || 0,
      hasVariants: productMode === "variants", // 🆕
      // 🆕 Include variants if in variant mode
      ...(productMode === "variants" && pendingVariants.length > 0 && {
        variants: pendingVariants,
      }),
    };

    // A metadata-only edit must never replay stale inventory or commercial fields.
    if (editingProduct && !variantsDirty && Object.keys(form.formState.dirtyFields).length === 0 && productMode === (editingProduct.hasVariants ? 'variants' : 'single')) {
      for (const key of Object.keys(processedData)) delete (processedData as any)[key];
    }
    delete (processedData as any).catalogMetadata;
    if (metadataDirty || metadataClear || reviewOnSave) {
      Object.assign(processedData, {
        catalogMetadata: metadataClear ? null : metadataDraft,
        catalogMetadataRevision: editingProduct?.catalogMetadata?.revision ?? 0,
        catalogMetadataAction: reviewOnSave ? 'verify' : 'save',
      });
    }
    console.log("✏️ Editing product?", editingProduct?.id);
    
    // 🆕 Validate variants
    if (productMode === "variants" && pendingVariants.length === 0 && !editingProduct?.hasVariants) {
      toast({
        title: "Validation error",
        description: "Please add at least one variant",
        variant: "destructive",
      });
      return;
    }

    try {
      if (editingProduct) {
        console.log("🔄 Calling UPDATE mutation");
        updateMutation.mutate({ id: editingProduct.id, data: processedData });
      } else {
        console.log("➕ Calling CREATE mutation");
        createMutation.mutate(processedData);
      }
    } catch (err) {
      console.error("❌ Submission error:", err);
    }
  };

  const getChefName = (chefId: string | null) => {
    if (!chefId) return "Not Assigned";
    const chef = chefs?.find(c => c.id === chefId);
    return chef?.name || "Unknown Chef";
  };

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return "No Category";
    const category = categories?.find(c => c.id === categoryId);
    return category?.name || "Unknown";
  };

  // Pre-calculate filter matches for each product to build dependent dropdowns
  const productMatches = (products || []).map(product => {
    const searchLower = searchQuery.toLowerCase();
    const categoryName = getCategoryName(product.categoryId).toLowerCase();
    const chefName = getChefName(product.chefId).toLowerCase();
    const sectionName = (product.section || "Others").toLowerCase();

    const matchesSearch = searchQuery === "" || 
      product.name.toLowerCase().includes(searchLower) ||
      product.description.toLowerCase().includes(searchLower) ||
      categoryName.includes(searchLower) ||
      chefName.includes(searchLower) ||
      sectionName.includes(searchLower);
      
    const matchesCategory = categoryFilter === "all" || categoryFilter === "" || product.categoryId === categoryFilter;
    const matchesChef = chefFilter === "all" || chefFilter === "" || product.chefId === chefFilter;
    const productSection = product.section || "Others";
    const matchesSection = sectionFilter === "all" || sectionFilter === "" || productSection === sectionFilter;

    return { product, matchesSearch, matchesCategory, matchesChef, matchesSection, productSection };
  });

  const filteredProducts = (() => {
    let filtered = productMatches
      .filter(p => p.matchesSearch && p.matchesCategory && p.matchesChef && p.matchesSection)
      .map(p => p.product);

    // Sort
    filtered.sort((a, b) => {
      switch (sortBy) {
        case "name":
          return a.name.localeCompare(b.name);
        case "price":
          return a.price - b.price;
        case "stock":
          return (b.stockQuantity || 0) - (a.stockQuantity || 0);
        default:
          return 0;
      }
    });

    return filtered;
  })();

  // Build available options for dependent dropdowns
  const validForCategory = productMatches.filter(p => p.matchesSearch && p.matchesChef && p.matchesSection);
  const availableCategoryIds = new Set(validForCategory.map(p => p.product.categoryId));
  const availableCategories = (categories || []).filter(c => availableCategoryIds.has(c.id));

  const validForChef = productMatches.filter(p => p.matchesSearch && p.matchesCategory && p.matchesSection);
  const availableChefIds = new Set(validForChef.map(p => p.product.chefId));
  const availableChefs = (chefs || []).filter(c => availableChefIds.has(c.id));

  const validForSection = productMatches.filter(p => p.matchesSearch && p.matchesCategory && p.matchesChef);
  const availableSections = Array.from(new Set(validForSection.map(p => p.productSection))).sort();

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">Products</h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">Manage your food products</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setViewMode(viewMode === "grid" ? "table" : "grid")}
            >
              {viewMode === "grid" ? <List className="h-4 w-4" /> : <Grid3x3 className="h-4 w-4" />}
            </Button>
            <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) { setEditingProduct(null); form.reset(); } }}>
              <DialogTrigger asChild>
                <Button disabled={!canCreate} data-testid="button-add-product" onClick={() => { setVariantsDirty(false); setMetadataDraft({}); setMetadataDirty(false); setMetadataClear(false); setReviewOnSave(false); }}>
                  <Plus className="w-4 h-4 mr-2" />
                  Add Product
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{editingProduct ? "Edit Product" : "Add New Product"}</DialogTitle>
                </DialogHeader>
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Product Name</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="Enter product name" data-testid="input-product-name" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Description</FormLabel>
                          <FormControl>
                            <Textarea {...field} placeholder="Enter product description" data-testid="input-product-description" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="hotelPrice"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Hotel/Supplier Cost (₹)</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                placeholder="0" 
                                onChange={(e) => field.onChange(parseInt(e.target.value))}
                                data-testid="input-hotel-price"
                              />
                            </FormControl>
                            <p className="text-xs text-gray-500 mt-1">What you pay the supplier/hotel</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="price"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>RotiHai Selling Price (₹)</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                type="number" 
                                placeholder="0" 
                                onChange={(e) => field.onChange(parseInt(e.target.value))} 
                                data-testid="input-product-price"
                              />
                            </FormControl>
                            <p className="text-xs text-gray-500 mt-1">What customers pay</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    {/* Auto-calculated profit display */}
                    {form.watch("price") > 0 && form.watch("hotelPrice") > 0 && (
                      <div className="p-3 rounded-md bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800">
                        <div className="grid grid-cols-3 gap-4 text-sm">
                          <div>
                            <p className="text-gray-600 dark:text-gray-400">Gross List Difference</p>
                            <p className="font-bold text-green-600">₹{form.watch("price") - form.watch("hotelPrice")}</p>
                          </div>
                          <div>
                            <p className="text-gray-600 dark:text-gray-400">Markup on Hotel price</p>
                            <p className="font-bold text-green-600">
                              {form.watch("hotelPrice") > 0 ? (((form.watch("price") - form.watch("hotelPrice")) / form.watch("hotelPrice") * 100).toFixed(1)) : "0"}%
                            </p>
                          </div>
                          <div>
                            <p className="text-gray-600 dark:text-gray-400">Status</p>
                            <p className="font-bold">
                              {form.watch("price") < form.watch("hotelPrice") ? "Below Hotel price" : "Manual prices"}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 🆕 PRICING MODE SELECTOR */}
                    <div className="border-t pt-4 mt-4">
                      <h3 className="text-sm font-semibold mb-3 text-slate-700 dark:text-slate-300">Pricing & Sizes</h3>
                      <div className="flex gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            checked={productMode === "single"}
                            onChange={() => {
                              setProductMode("single");
                              setPendingVariants([]);
                            }}
                            className="w-4 h-4"
                          />
                          <span>Single Price (one size)</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            checked={productMode === "variants"}
                            onChange={() => setProductMode("variants")}
                            className="w-4 h-4"
                          />
                          <span>Multiple Variants (Half/Full/Large)</span>
                        </label>
                      </div>
                    </div>

                    {/* 🆕 VARIANT MODE - Show variant manager button */}
                    {productMode === "variants" && (
                      <div className="border rounded-lg p-4 bg-slate-50 dark:bg-slate-900">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-semibold text-sm">Product Variants</p>
                            <p className="text-xs text-gray-500 mt-1">
                              {pendingVariants.length > 0
                                ? `${pendingVariants.length} variant(s) added`
                                : "Add sizes like Half, Full, Regular"}
                            </p>
                          </div>
                          <Button
                            type="button"
                            onClick={() => setIsVariantManagerOpen(true)}
                            variant="outline"
                          >
                            {pendingVariants.length > 0 ? "Edit Variants" : "Add Variants"}
                          </Button>
                        </div>
                        {pendingVariants.length > 0 && (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            {pendingVariants.map((v, idx) => (
                              <Badge key={idx} variant="secondary">
                                {v.name} - ₹{v.price}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="categoryId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Category *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="select-product-category">
                                  <SelectValue placeholder="Select category" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {categories?.map((cat) => (
                                  <SelectItem key={cat.id} value={cat.id}>
                                    {cat.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="fulfillmentMode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Fulfillment Mode</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value || "inherit"}>
                              <FormControl>
                                <SelectTrigger data-testid="select-product-fulfillment-mode">
                                  <SelectValue placeholder="Select mode" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="inherit">Inherit from Chef/Category</SelectItem>
                                <SelectItem value="instant">⚡ Instant Only</SelectItem>
                                <SelectItem value="preorder">🕐 Pre-order Only</SelectItem>
                              </SelectContent>
                            </Select>
                            <p className="text-xs text-gray-500 mt-1">Override chef's capability</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="chefId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Assign Chef (Optional)</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || "none"}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select chef" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="none">No Chef</SelectItem>
                              {chefs?.map((chef) => (
                                <SelectItem key={chef.id} value={chef.id}>
                                  {chef.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {/* ===== MENU SECTIONS FIELDS ===== */}
                    <div className="border-t pt-4 mt-4">
                      <h3 className="text-sm font-semibold mb-3 text-slate-700 dark:text-slate-300">Menu Sections (Optional)</h3>
                      
                      <FormField
                        control={form.control}
                        name="section"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Section Name</FormLabel>
                            <FormControl>
                              <Input 
                                {...field} 
                                value={field.value || ""}
                                placeholder="e.g., Aloo & Noodle Frankies" 
                                data-testid="input-product-section"
                              />
                            </FormControl>
                            <FormDescription>
                              Group products within the same category. Leave empty for "Others" section.
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <div className="grid grid-cols-2 gap-4 mt-4">
                        <FormField
                          control={form.control}
                          name="sectionOrder"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Section Order</FormLabel>
                              <FormControl>
                                <Input 
                                  {...field} 
                                  type="number" 
                                  placeholder="0" 
                                  onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                                  data-testid="input-section-order"
                                />
                              </FormControl>
                              <FormDescription>
                                Lower = appears first (0, 10, 20, ...)
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="sortOrder"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Product Order in Section</FormLabel>
                              <FormControl>
                                <Input 
                                  {...field} 
                                  type="number" 
                                  placeholder="0" 
                                  onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                                  data-testid="input-sort-order"
                                />
                              </FormControl>
                              <FormDescription>
                                Lower = appears first within section
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                    {/* ===== END MENU SECTIONS ===== */}
                    <FormField
                      control={form.control}
                      name="image"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Product Image <span className="text-muted-foreground font-normal text-xs">(Optional — leave blank to show a text-only layout)</span></FormLabel>
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <FormControl className="flex-1">
                                <Input
                                  {...field}
                                  placeholder="https://... or /uploads/..."
                                  data-testid="input-product-image"
                                />
                              </FormControl>
                              <ImageUploader
                                onImageUpload={(url) => field.onChange(url)}
                                disabled={field.disabled}
                                uploadType="product"
                              />
                            </div>
                            {field.value && (
                              <div className="flex gap-2">
                                <img
                                  src={field.value}
                                  alt="Product preview"
                                  className="w-20 h-20 object-cover rounded-md border"
                                  onError={() => {
                                    console.warn("Failed to load image preview");
                                  }}
                                />
                                <div className="flex-1 text-xs text-gray-500 break-all pt-1">
                                  {field.value}
                                </div>
                              </div>
                            )}
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="stockQuantity"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Stock Quantity</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" onChange={(e) => field.onChange(parseInt(e.target.value))} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="lowStockThreshold"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Low Stock Threshold</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" onChange={(e) => field.onChange(parseInt(e.target.value))} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="flex flex-col gap-4">
                      <FormField
                        control={form.control}
                        name="isCustomizable"
                        render={({ field }) => (
                          <FormItem className="flex items-center justify-between rounded-lg border p-4">
                            <div className="space-y-0.5">
                              <FormLabel className="text-base">Customizable</FormLabel>
                              <FormDescription>
                                Allow customers to customize this product
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Switch checked={field.value} onCheckedChange={field.onChange} />
                            </FormControl>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="offerPercentage"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Discount per item (₹)</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                min="0"
                                max="999999"
                                placeholder="Enter discount amount in rupees"
                                {...field}
                                onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                              />
                            </FormControl>
                            <FormDescription>
                              Rupees off each listed item or bundle. For size variants, applies to each selected size up to its price. Enter 0 for no discount.
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="flex gap-4">
                      <FormField
                        control={form.control}
                        name="isVeg"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormLabel>Vegetarian</FormLabel>
                            <FormControl>
                              <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-product-veg" />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="isCustomizable"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormLabel>Customizable</FormLabel>
                            <FormControl>
                              <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-product-customizable" />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="isAvailable"
                        render={({ field }) => (
                          <FormItem className="flex items-center gap-2">
                            <FormLabel>Available in Menu</FormLabel>
                            <FormControl>
                              <Switch checked={field.value} onCheckedChange={field.onChange} />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>
                    <details className="rounded-md border p-4 space-y-3" data-testid="catalog-metadata-section">
                      <summary className="cursor-pointer font-medium">Discovery &amp; Preparation</summary>
                      <p className="text-sm text-muted-foreground">Optional recipe facts. Missing values are UNKNOWN. Saving facts does not verify them. No added sugar/salt/oil does not mean free or low; less does not mean low. Customizable does not verify a recipe change.</p>
                      <p className="text-sm">Status: {metadataClear ? 'Clear pending — no verified claims after save' : metadataDirty ? (reviewOnSave ? 'Changes pending review on save' : 'Draft changes pending — save removes verification') : (editingProduct as any)?.catalogReviewCurrent ? 'Verified for saved recipe and scope' : 'Not Reviewed / stale'} · Revision {editingProduct?.catalogMetadata?.revision ?? 0}</p>
                      {!metadataClear && <>
                        <div className="grid grid-cols-2 gap-3">
                          {(['cuisine', 'spiceLevel', 'dishType', 'foodStyle'] as const).map(key => <div key={key}>
                            <label className="text-sm font-medium" htmlFor={`metadata-${key}`}>{({cuisine:'Cuisine',spiceLevel:'Spice level',dishType:'Dish type',foodStyle:'Food style'})[key]}</label>
                            <Select value={metadataDraft.discovery?.[key] || 'unknown'} onValueChange={value => { setMetadataDirty(true); setMetadataDraft(m => ({...m, discovery: {...m.discovery, [key]: value === 'unknown' ? null : value}})); }}>
                              <SelectTrigger id={`metadata-${key}`}><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="unknown">UNKNOWN / Not Reviewed</SelectItem>{catalogVocabulary[key].map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>)}
                        </div>
                        <fieldset className="space-x-3"><legend className="text-sm font-medium">Taste (none selected = UNKNOWN)</legend>
                          {catalogVocabulary.tasteTags.map(value => <label key={value} className="inline-flex gap-1 items-center"><input type="checkbox" checked={metadataDraft.discovery?.tasteTags?.includes(value) ?? false} onChange={e => { const checked=e.target.checked; setMetadataDirty(true); setMetadataDraft(m => ({...m,discovery:{...m.discovery,tasteTags:checked ? [...(m.discovery?.tasteTags || []),value] : m.discovery?.tasteTags?.filter(t => t !== value)}})); }} />{value === 'sour' ? 'Sour / Tangy' : value}</label>)}
                        </fieldset>
                        <div className="grid grid-cols-2 gap-3">
                          {preparationKeys.map(key => <div key={key}><label htmlFor={`metadata-${key}`} className="text-sm font-medium">{({noAddedSugar:'No added sugar',lowSugar:'Low sugar',noAddedSalt:'No added salt',lowSalt:'Low salt',noAddedOil:'No added oil',lowOil:'Low oil',vegan:'Vegan'})[key]}</label>
                            <Select value={metadataDraft.defaultPreparation?.[key] || 'UNKNOWN'} onValueChange={value => { setMetadataDirty(true); setMetadataDraft(m => ({...m,defaultPreparation:{...m.defaultPreparation,[key]:value}})); }}>
                              <SelectTrigger id={`metadata-${key}`}><SelectValue /></SelectTrigger><SelectContent>{(['UNKNOWN','YES','NO'] as const).map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>)}
                        </div>
                        <fieldset><legend className="text-sm font-medium">Recipe scope (explicit, never inherited by new variants)</legend>
                          {productMode === 'single' ? <label className="flex gap-2"><input type="checkbox" checked={metadataDraft.scope?.base ?? false} onChange={e => { setMetadataDirty(true); setMetadataDraft(m => ({...m,scope:{base:e.target.checked,variantIds:[]}})); }} />Standard base recipe</label> : <>
                            {!editingProduct && <p className="text-sm">Create the product first, then review its saved variant IDs.</p>}
                            {scopeError && <p role="alert">Could not load variants. Reload before verifying.</p>}
                            {(scopeVariants || []).map(v => <label key={v.id} className="flex gap-2"><input type="checkbox" checked={metadataDraft.scope?.variantIds.includes(v.id) ?? false} onChange={e => { const checked=e.target.checked; setMetadataDirty(true); setMetadataDraft(m => ({...m,scope:{base:false,variantIds:checked ? [...(m.scope?.variantIds || []),v.id] : (m.scope?.variantIds || []).filter(id => id !== v.id)}})); }} />{v.displayName || v.name} ({v.id})</label>)}
                          </>}
                        </fieldset>
                        <label className="block text-sm font-medium">Private evidence / chef recipe reference
                          <Textarea maxLength={2000} value={metadataDraft.evidenceBasis || ''} onChange={e => { setMetadataDirty(true); setMetadataDraft(m => ({...m,evidenceBasis:e.target.value})); }} placeholder="Source: chef/reference; Date: YYYY-MM-DD; Recipe: version; Facts: basis for each claim (use separate lines). Low sugar/salt/oil must stay UNKNOWN pending standards." />
                        </label>
                        {admin?.role === 'super_admin' && editingProduct && <label className="flex gap-2 text-sm"><input type="checkbox" checked={reviewOnSave} disabled={scopeError} onChange={e => setReviewOnSave(e.target.checked)} />I reviewed the entered facts, evidence and selected recipe scope; verify on save.</label>}
                        <p className="text-xs text-muted-foreground">Recipe edits invalidate review. Different recipes need separate review; unselected variants stay UNKNOWN. Only super admins can verify. Save price-only edits without changing this section to preserve review.</p>
                      </>}
                      {metadataClear && <p role="status">All metadata will be cleared and unverified when saved.</p>}
                      <Button type="button" variant="outline" onClick={() => { setMetadataClear(v => !v); setReviewOnSave(false); }}>{metadataClear ? 'Cancel clearing' : 'Clear all metadata on save'}</Button>
                    </details>
                    <DialogFooter>
                      <Button 
                        type="submit" 
                        disabled={createMutation.isPending || updateMutation.isPending} 
                        data-testid="button-save-product"
                        onClick={() => console.log("🖱️ BUTTON CLICKED - Form is valid:", form.formState.isValid, "Errors:", form.formState.errors)}
                      >
                        {createMutation.isPending || updateMutation.isPending ? "Saving..." : editingProduct ? "Update" : "Create"}
                      </Button>
                    </DialogFooter>

                    {/* 🆕 Variant Manager Dialog */}
                    <VariantManagerDialog
                      isOpen={isVariantManagerOpen}
                      onClose={() => setIsVariantManagerOpen(false)}
                      variants={pendingVariants}
                      onVariantsChange={variants => { setPendingVariants(variants); setVariantsDirty(true); }}
                    />
                  </form>
                </Form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Search and Filter Controls */}
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
              {/* Search Input */}
              <Input
                placeholder="Search products..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="lg:col-span-2"
              />
              
              {/* Category Filter */}
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {availableCategories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              
              {/* Section Filter */}
              <Select value={sectionFilter} onValueChange={setSectionFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Section" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sections</SelectItem>
                  {availableSections.map((section) => (
                    <SelectItem key={section} value={section}>
                      {section}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              
              {/* Chef Filter */}
              <Select value={chefFilter} onValueChange={setChefFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Chef" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Chefs</SelectItem>
                  {availableChefs.map((chef) => (
                    <SelectItem key={chef.id} value={chef.id}>
                      {chef.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              
              {/* Sort By */}
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as "name" | "price" | "stock")}>
                <SelectTrigger>
                  <SelectValue placeholder="Sort" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Sort: Name</SelectItem>
                  <SelectItem value="price">Sort: Price</SelectItem>
                  <SelectItem value="stock">Sort: Stock</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {filteredProducts.length < (products?.length || 0) && (
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
                Showing {filteredProducts.length} of {products?.length || 0} products
              </p>
            )}
          </CardContent>
        </Card>

        {isLoading ? (
          <Card>
            <CardContent className="text-center py-12">
              <p className="text-slate-600 dark:text-slate-400">Loading products...</p>
            </CardContent>
          </Card>
        ) : !products || products.length === 0 ? (
          <Card>
            <CardContent className="text-center py-12">
              <p className="text-slate-600 dark:text-slate-400">No products found. Add your first product to get started!</p>
            </CardContent>
          </Card>
        ) : filteredProducts.length === 0 ? (
          <Card>
            <CardContent className="text-center py-12">
              <p className="text-slate-600 dark:text-slate-400">No products match your filters. Try adjusting your search or filters.</p>
            </CardContent>
          </Card>
        ) : viewMode === "table" ? (
          <Card>
            <CardHeader>
              <CardTitle>All Products</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Section</TableHead>
                      <TableHead>Chef</TableHead>
                      <TableHead>Hotel Agreed Price</TableHead>
                      <TableHead>Customer Selling Price</TableHead>
                      <TableHead>Gross List Difference</TableHead>
                      <TableHead>Markup on Hotel Price</TableHead>
                      <TableHead>Offer</TableHead>
                      <TableHead>Stock</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProducts.map((product) => (
                      <TableRow key={product.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {product.image && product.image.trim() ? (
                              <img
                                src={getImageUrl(product.image)}
                                alt={product.name}
                                className="w-12 h-12 rounded object-cover"
                                onError={handleImageError}
                              />
                            ) : (
                              <div className="w-12 h-12 rounded bg-muted flex items-center justify-center flex-shrink-0">
                                <UtensilsCrossed className="h-5 w-5 text-muted-foreground" />
                              </div>
                            )}
                            <div>
                              <div className="font-medium">{product.name}</div>
                              <div className="text-sm text-muted-foreground line-clamp-1">
                                {product.description}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{getCategoryName(product.categoryId)}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-xs">
                            {product.section || "Others"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span className="text-sm">{getChefName(product.chefId)}</span>
                        </TableCell>
                        <TableCell>
                          <span className="text-sm font-medium">₹{product.hotelPrice || 0}</span>
                        </TableCell>
                        <TableCell>
                          {product.offerPercentage > 0 ? (
                            <div className="flex flex-col">
                              <span className="line-through text-slate-500 text-sm">₹{product.price}</span>
                              <span className="font-semibold text-green-600">₹{discountedUnitPricePaise(product.price,product.offerPercentage||0)/100}</span>
                            </div>
                          ) : (
                            <span className="font-medium">₹{product.price}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-sm font-bold text-green-600">
                            ₹{(product.price || 0) - (product.hotelPrice || 0)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-sm font-bold">
                            {product.hotelPrice && product.hotelPrice > 0 
                              ? (((product.price - product.hotelPrice) / product.hotelPrice * 100).toFixed(1) + "%")
                              : "-"}
                          </span>
                        </TableCell>
                        <TableCell>
                          {product.offerPercentage > 0 ? (
                            <Badge variant="destructive" className="bg-green-600">
                              ₹{product.offerPercentage} OFF
                            </Badge>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className={product.stockQuantity && product.stockQuantity < (product.lowStockThreshold || 20) ? "text-yellow-600" : ""}>
                            {product.stockQuantity || 0}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={product.isVeg ? "default" : "destructive"} className="text-xs">
                            {product.isVeg ? "Veg" : "Non-Veg"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Switch
                            checked={product.isAvailable ?? true}
                            disabled={!canEdit}
                            onCheckedChange={(checked) => 
                              toggleAvailabilityMutation.mutate({ id: product.id, isAvailable: checked })
                            }
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex gap-1 justify-end">
                            <Button size="sm" variant="outline" disabled={!canEdit} onClick={() => handleEdit(product)}>
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <Button size="sm" variant="outline" disabled={!canDelete} onClick={() => deleteMutation.mutate(product.id)}>
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProducts.map((product) => (
              <Card 
                key={product.id} 
                data-testid={`card-product-${product.id}`}
                className={product.isAvailable === false ? "opacity-60" : ""}
              >
                {product.image && product.image.trim() ? (
                  <div className="relative">
                    <img 
                      src={getImageUrl(product.image)}
                      alt={product.name} 
                      className={`w-full aspect-video object-cover rounded-t-lg ${product.isAvailable === false ? "grayscale" : ""}`}
                      onError={handleImageError}
                    />
                    {product.isAvailable === false && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-t-lg">
                        <Badge variant="destructive" className="text-sm">
                          UNAVAILABLE
                        </Badge>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-full aspect-video bg-muted rounded-t-lg flex items-center justify-center">
                    <UtensilsCrossed className="h-8 w-8 text-muted-foreground" />
                  </div>
                )}
                <CardContent className="p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className={`font-semibold text-lg text-slate-900 dark:text-slate-100 ${product.isAvailable === false ? "text-muted-foreground" : ""}`}>
                      {product.name}
                    </h3>
                    <Switch
                      checked={product.isAvailable ?? true}
                      disabled={!canEdit}
                      onCheckedChange={(checked) =>
                        toggleAvailabilityMutation.mutate({ id: product.id, isAvailable: checked })
                      }
                      data-testid={`switch-product-${product.id}`}
                    />
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mb-2 line-clamp-2">{product.description}</p>
                  <div className="space-y-2 mb-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Category:</span>
                      <Badge variant="outline">{getCategoryName(product.categoryId)}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Chef:</span>
                      <span>{getChefName(product.chefId)}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Stock:</span>
                      <span className={product.stockQuantity && product.stockQuantity < (product.lowStockThreshold || 20) ? "text-yellow-600 font-semibold" : ""}>{product.stockQuantity || 0}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm flex-wrap">
                      <Badge variant={product.isVeg ? "default" : "destructive"} className="text-xs">
                        {product.isVeg ? "Veg" : "Non-Veg"}
                      </Badge>
                      {product.isCustomizable && (
                        <Badge variant="secondary" className="text-xs">Customizable</Badge>
                      )}
                      <Badge variant={product.isAvailable !== false ? "default" : "destructive"} className="text-xs">
                        {product.isAvailable !== false ? "Available" : "Unavailable"}
                      </Badge>
                      {product.offerPercentage > 0 && (
                        <Badge variant="destructive" className="bg-green-600 text-xs">
                          ₹{product.offerPercentage} OFF
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 mb-3">
                    <div className="grid grid-cols-2 gap-2 text-xs mb-2">
                      <div>
                        <p className="text-muted-foreground">Hotel Cost</p>
                        <p className="font-semibold">₹{product.hotelPrice || 0}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Gross List Difference</p>
                        <p className="font-bold text-green-600">₹{(product.price || 0) - (product.hotelPrice || 0)}</p>
                      </div>
                    </div>
                    {product.hotelPrice && product.hotelPrice > 0 && (
                      <div className="text-xs text-muted-foreground">
                        Markup on Hotel price <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {((product.price - product.hotelPrice) / product.hotelPrice * 100).toFixed(1)}%
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {product.offerPercentage > 0 ? (
                        <span>₹{discountedUnitPricePaise(product.price,product.offerPercentage||0)/100}</span>
                      ) : (
                        <span>₹{product.price}</span>
                      )}
                    </span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" disabled={!canEdit} onClick={() => handleEdit(product)} data-testid={`button-edit-${product.id}`}>
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button size="sm" variant="outline" disabled={!canDelete} onClick={() => deleteMutation.mutate(product.id)} data-testid={`button-delete-${product.id}`}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}