import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import api from "@/lib/apiClient";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Plus, TrendingUp, Info, Loader2 } from "lucide-react";
import { OfferForm } from "@/components/admin/OfferForm";
import { OffersTable } from "@/components/admin/OffersTable";

interface Offer {
  id: string;
  productId: string;
  productName?: string;
  name: string;
  description?: string;
  promotionalPrice: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
  createdAt: string;
  redemptionCount?: number;
  maxRedemptions?: number;
}

interface Product {
  id: string;
  name: string;
  price: number;
  hotelPrice: number;
  offerPercentage: number;
  effectivePrice: number;
  hasActiveOffer: boolean;
  activeOffer?: Offer;
}

/**
 * AdminOffers Component
 * 
 * Phase 2 Implementation: Connected to backend APIs
 * 
 * This component provides a complete admin interface for creating and managing
 * product-level promotional offers with tiered pricing support.
 * 
 * Connected to:
 * - GET /api/admin/offers - List all offers
 * - POST /api/admin/offers - Create new offer
 * - PUT /api/admin/offers/:offerId - Update offer
 * - POST /api/admin/offers/:offerId/activate - Activate
 * - POST /api/admin/offers/:offerId/deactivate - Deactivate
 * - DELETE /api/admin/offers/:offerId - Delete
 * - GET /api/admin/products - Get products dropdown
 */
export default function AdminOffers() {
  const { toast } = useToast();
  
  // State management
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const { data: offersData, isLoading: offersLoading, error: listError, refetch: reloadOffers } = useQuery({
    queryKey: ["/api/admin/offers", "management"],
    queryFn: async () => (await api.get<{ offers: Offer[] }>("/api/admin/offers?view=management")).data,
  });
  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: ["/api/admin/products"],
    queryFn: async () => (await api.get<Product[]>("/api/admin/products")).data,
  });

  const offers = offersData?.offers ?? [];
  const isLoadingInitial = offersLoading || productsLoading;

  // Filtering
  const now = new Date();
  const activeOffers = offers.filter(
    (o) => o.isActive && new Date(o.validUntil) >= now
  );
  const expiredOffers = offers.filter(
    (o) => !o.isActive || new Date(o.validUntil) < now
  );
  const filteredActiveOffers = activeOffers.filter(
    (o) =>
      o.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      o.productName?.toLowerCase().includes(searchTerm.toLowerCase())
  );
  const filteredExpiredOffers = expiredOffers.filter(
    (o) =>
      o.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      o.productName?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Handlers
  const handleCreate = () => {
    setEditingOffer(null);
    setSaveError("");
    setIsDialogOpen(true);
  };

  const handleEdit = (offer: Offer) => {
    setEditingOffer(offer);
    setSaveError("");
    setIsDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/admin/offers/${id}`);
      await queryClient.refetchQueries({
        queryKey: ["/api/admin/offers"]
      });
      toast({
        title: "✓ Offer Deleted",
        description: "The offer has been removed successfully.",
      });
    } catch (error: any) {
      toast({
        title: "✗ Delete Failed",
        description: error.response?.data?.message || error.message || "Failed to delete offer.",
        variant: "destructive",
      });
    }
  };

  const handleSave = async (formData: any) => {
    setSaveError("");
    setIsLoading(true);

    try {
      const url = editingOffer
        ? `/api/admin/offers/${editingOffer.id}`
        : "/api/admin/offers";
      const method = editingOffer ? "put" : "post";

      const response = editingOffer
        ? await api.put(url, formData)
        : await api.post(url, formData);

      // Invalidate cache and force immediate refetch
      await queryClient.invalidateQueries({ 
        queryKey: ["/api/admin/offers"]
      });
      
      // Force refetch to complete before closing dialog
      await queryClient.refetchQueries({
        queryKey: ["/api/admin/offers"]
      });

      if (editingOffer) {
        toast({
          title: "✓ Offer Updated",
          description: `"${formData.name}" has been updated successfully.`,
        });
      } else {
        toast({
          title: "✓ Offer Created",
          description: `"${formData.name}" has been created successfully.`,
        });
      }

      setIsDialogOpen(false);
      setEditingOffer(null);
    } catch (error: any) {
      setSaveError(error.response?.data?.message || error.message || "Unable to save the offer.");
      void reloadOffers();
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivate = async (offerId: string) => {
    try {
      await api.post(`/api/admin/offers/${offerId}/activate`, {});
      await queryClient.refetchQueries({
        queryKey: ["/api/admin/offers"]
      });
      toast({
        title: "✓ Offer Activated",
        description: "The offer is now active.",
      });
    } catch (error: any) {
      toast({
        title: "✗ Activation Failed",
        description: error.response?.data?.message || error.message || "Failed to activate offer.",
        variant: "destructive",
      });
    }
  };

  const handleDeactivate = async (offerId: string) => {
    try {
      await api.post(`/api/admin/offers/${offerId}/deactivate`, {});
      await queryClient.refetchQueries({
        queryKey: ["/api/admin/offers"]
      });
      toast({
        title: "✓ Offer Deactivated",
        description: "The offer is now inactive.",
      });
    } catch (error: any) {
      toast({
        title: "✗ Deactivation Failed",
        description: error.response?.data?.message || error.message || "Failed to deactivate offer.",
        variant: "destructive",
      });
    }
  };

  if (isLoadingInitial) {
    return (
      <AdminLayout>
        <div className="flex items-center justify-center min-h-screen">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="w-8 h-8 animate-spin" />
            <p>Loading offers...</p>
          </div>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">Product Offers</h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">
              Manage promotional pricing for products
            </p>
          </div>
          <Button onClick={handleCreate} className="gap-2">
            <Plus className="w-4 h-4" />
            Create Offer
          </Button>
        </div>

        {/* Info Card */}
        <Card className="bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2 text-blue-800 dark:text-blue-300">
              <Info className="w-5 h-5" />
              How Product Offers Work
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-700 dark:text-slate-300 space-y-2">
            <p>
              <strong>Product offers</strong> allow you to set promotional pricing for specific products with quantity-based tiers.
            </p>
            <p>
              Example: Butter Roti at ₹5 for the first 5 units, then ₹10 for additional units.
            </p>
            <div className="grid grid-cols-3 gap-4 mt-3 text-xs bg-white/50 dark:bg-black/20 p-3 rounded">
              <div>
                <span className="font-semibold">Qty 1-5</span>
                <div>₹5 each (discounted)</div>
              </div>
              <div>
                <span className="font-semibold">Qty 6+</span>
                <div>₹10 each (regular)</div>
              </div>
              <div>
                <span className="font-semibold">Total (Qty 6)</span>
                <div>₹35 (5×₹5 + 1×₹10)</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Search Bar */}
        <div>
          <input
            type="text"
            placeholder="Search offers by name or product..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-3 py-2 border rounded-lg bg-white dark:bg-slate-950 border-gray-200 dark:border-slate-800"
          />
        </div>

        {/* Tabs */}
        {listError ? <div role="alert" className="space-y-2">
          <p>Could not load product offers. {listError.message}</p>
          <Button variant="outline" onClick={() => void reloadOffers()}>Retry</Button>
        </div> : <Tabs defaultValue="all" className="space-y-4">
          <TabsList>
            <TabsTrigger value="active" className="gap-2">
              <TrendingUp className="w-4 h-4" />
              Active ({activeOffers.length})
            </TabsTrigger>
            <TabsTrigger value="all">All Offers ({offers.length})</TabsTrigger>
            <TabsTrigger value="expired">Expired ({expiredOffers.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="active">
            <OffersTable
              offers={filteredActiveOffers}
              emptyMessage={offers.length ? "No offers match this view." : "No offers created yet"}
              onActivate={handleActivate}
              onDeactivate={handleDeactivate}
              onEdit={handleEdit}
              onDelete={handleDelete}
              isLoading={isLoading}
            />
          </TabsContent>

          <TabsContent value="all">
            <OffersTable
              offers={offers.filter((o) =>
                o.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                o.productName?.toLowerCase().includes(searchTerm.toLowerCase())
              )}
              emptyMessage={offers.length ? "No offers match this view." : "No offers created yet"}
              onActivate={handleActivate}
              onDeactivate={handleDeactivate}
              onEdit={handleEdit}
              onDelete={handleDelete}
              isLoading={isLoading}
            />
          </TabsContent>

          <TabsContent value="expired">
            <OffersTable
              offers={filteredExpiredOffers}
              emptyMessage={offers.length ? "No offers match this view." : "No offers created yet"}
              onActivate={handleActivate}
              onDeactivate={handleDeactivate}
              onEdit={handleEdit}
              onDelete={handleDelete}
              isLoading={isLoading}
            />
          </TabsContent>
        </Tabs>}

        {/* Create/Edit Dialog */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingOffer ? `Edit Offer: ${editingOffer.name}` : "Create New Product Offer"}
              </DialogTitle>
            </DialogHeader>
            <OfferForm
              offer={editingOffer || undefined}
              allOffers={offers}
              products={products.map(product => ({ ...product, effectivePrice: Math.max(0, product.price - product.offerPercentage) }))}
              saveError={saveError}
              onSave={handleSave}
              onCancel={() => {
                setIsDialogOpen(false);
                setEditingOffer(null);
              }}
              isLoading={isLoading}
            />
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
