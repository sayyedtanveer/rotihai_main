/**
 * Admin Voice Ordering Management Dashboard
 * Manage AI attributes, product backfill, rate limits, and cost tracking
 */

import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Edit2, Settings, TrendingUp, AlertCircle, CheckCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface Cuisine {
  id: string;
  name: string;
  description: string;
  displayOrder?: number;
}

interface Attribute {
  id: string;
  name: string;
  description?: string;
  level?: number;
  iconName?: string;
}

interface Product {
  id: string;
  name: string;
  description?: string;
  cuisines: string[];
  spiceLevel?: string;
  dietary: string[];
}

interface VoiceOrderingSettings {
  dailyTranscriptionLimit: number;
  dailyIntentExtractionLimit: number;
  dailySearchLimit: number;
  monthlyApiBudget: number;
}

export default function AdminVoiceOrdering() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  
  // Cuisines state
  const [cuisines, setCuisines] = useState<Cuisine[]>([]);
  const [cuisineEditingId, setCuisineEditingId] = useState<string | null>(null);
  const [cuisineFormData, setCuisineFormData] = useState({ name: "", description: "", displayOrder: 999 });

  // Attributes state
  const [spiceLevels, setSpiceLevels] = useState<Attribute[]>([]);
  const [spiceEditingId, setSpiceEditingId] = useState<string | null>(null);
  const [spiceFormData, setSpiceFormData] = useState({ name: "", level: 1, description: "", iconName: "" });

  const [dietary, setDietary] = useState<Attribute[]>([]);
  const [dietaryEditingId, setDietaryEditingId] = useState<string | null>(null);
  const [dietaryFormData, setDietaryFormData] = useState({ name: "", description: "", iconName: "" });

  // Products state
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<string | null>(null);
  const [productCuisines, setProductCuisines] = useState<string[]>([]);
  const [productSpiceLevel, setProductSpiceLevel] = useState<string>("");
  const [productDietary, setProductDietary] = useState<string[]>([]);

  // Settings state
  const [settings, setSettings] = useState<VoiceOrderingSettings>({
    dailyTranscriptionLimit: 100,
    dailyIntentExtractionLimit: 50,
    dailySearchLimit: 500,
    monthlyApiBudget: 1000,
  });
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Loading/stats
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({
    totalTranscriptions: 0,
    totalIntentExtractions: 0,
    totalProductSearches: 0,
    monthlyApiCost: 0,
    averageConfidence: 0,
  });

  useEffect(() => {
    fetchStats();
    fetchCuisines();
    fetchSpiceLevels();
    fetchDietaryClassifications();
    fetchProducts();
    fetchSettings();
  }, []);

  // ═════════════════════════════════════════════════════════════════════════════
  // STATS & OVERVIEW
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchStats = async () => {
    try {
      const response = await fetch("/api/admin/voice-ordering/stats", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (error) {
      console.error("Failed to fetch stats:", error);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // CUISINES CRUD
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchCuisines = async () => {
    try {
      const response = await fetch("/api/admin/cuisines", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setCuisines(data);
      }
    } catch (error) {
      console.error("Failed to fetch cuisines:", error);
    }
  };

  const handleAddCuisine = async () => {
    if (!cuisineFormData.name.trim()) {
      toast({ title: "Error", description: "Cuisine name is required", variant: "destructive" });
      return;
    }

    try {
      setLoading(true);
      const token = localStorage.getItem("adminToken");
      console.log("[ADD-CUISINE] Sending request with token:", token ? "✅ Present" : "❌ Missing");
      
      const response = await fetch("/api/admin/cuisines", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(cuisineFormData),
      });

      console.log("[ADD-CUISINE] Response status:", response.status);
      
      if (response.ok) {
        const data = await response.json();
        console.log("[ADD-CUISINE] Success:", data);
        toast({ title: "Success", description: "Cuisine added successfully!" });
        setCuisineFormData({ name: "", description: "", displayOrder: 999 });
        fetchCuisines();
      } else {
        const error = await response.json();
        console.log("[ADD-CUISINE] Error response:", error);
        toast({ title: "Error", description: error.error || `Failed (${response.status})`, variant: "destructive" });
      }
    } catch (error) {
      console.error("[ADD-CUISINE] Exception:", error);
      toast({ title: "Error", description: error instanceof Error ? error.message : "Unknown error", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateCuisine = async (id: string) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/admin/cuisines/${id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        },
        body: JSON.stringify(cuisineFormData),
      });

      if (response.ok) {
        toast({ title: "Success", description: "Cuisine updated successfully!" });
        setCuisineFormData({ name: "", description: "", displayOrder: 999 });
        setCuisineEditingId(null);
        fetchCuisines();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to update cuisine", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCuisine = async (id: string) => {
    if (!confirm("Delete this cuisine?")) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/admin/cuisines/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });

      if (response.ok) {
        toast({ title: "Success", description: "Cuisine deleted!" });
        fetchCuisines();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete cuisine", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // SPICE LEVELS CRUD
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchSpiceLevels = async () => {
    try {
      const response = await fetch("/api/admin/spice-levels", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setSpiceLevels(data);
      }
    } catch (error) {
      console.error("Failed to fetch spice levels:", error);
    }
  };

  const handleAddSpiceLevel = async () => {
    if (!spiceFormData.name.trim()) {
      toast({ title: "Error", description: "Spice level name is required", variant: "destructive" });
      return;
    }

    try {
      setLoading(true);
      const response = await fetch("/api/admin/spice-levels", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        },
        body: JSON.stringify(spiceFormData),
      });

      if (response.ok) {
        toast({ title: "Success", description: "Spice level added!" });
        setSpiceFormData({ name: "", level: 1, description: "", iconName: "" });
        fetchSpiceLevels();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to add spice level", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSpiceLevel = async (id: string) => {
    if (!confirm("Delete this spice level?")) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/admin/spice-levels/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });

      if (response.ok) {
        toast({ title: "Success", description: "Spice level deleted!" });
        fetchSpiceLevels();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // DIETARY CLASSIFICATIONS CRUD
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchDietaryClassifications = async () => {
    try {
      const response = await fetch("/api/admin/dietary-classifications", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setDietary(data);
      }
    } catch (error) {
      console.error("Failed to fetch dietary:", error);
    }
  };

  const handleAddDietary = async () => {
    if (!dietaryFormData.name.trim()) {
      toast({ title: "Error", description: "Dietary name is required", variant: "destructive" });
      return;
    }

    try {
      setLoading(true);
      const response = await fetch("/api/admin/dietary-classifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        },
        body: JSON.stringify(dietaryFormData),
      });

      if (response.ok) {
        toast({ title: "Success", description: "Dietary added!" });
        setDietaryFormData({ name: "", description: "", iconName: "" });
        fetchDietaryClassifications();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to add dietary", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteDietary = async (id: string) => {
    if (!confirm("Delete this dietary?")) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/admin/dietary-classifications/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });

      if (response.ok) {
        toast({ title: "Success", description: "Dietary deleted!" });
        fetchDietaryClassifications();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to delete", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // PRODUCTS & VOICE ATTRIBUTES
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchProducts = async () => {
    try {
      const response = await fetch("/api/admin/products-for-voice", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setProducts(data);
      }
    } catch (error) {
      console.error("Failed to fetch products:", error);
    }
  };

  const handleSelectProduct = async (productId: string) => {
    setSelectedProduct(productId);
    try {
      const response = await fetch(`/api/admin/products/${productId}/voice-attributes`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setProductCuisines(data.cuisines || []);
        setProductSpiceLevel(data.spiceLevel || "");
        setProductDietary(data.dietary || []);
      }
    } catch (error) {
      console.error("Failed to fetch product attributes:", error);
    }
  };

  const handleSaveProductAttributes = async () => {
    if (!selectedProduct) {
      toast({ title: "Error", description: "Select a product first", variant: "destructive" });
      return;
    }

    try {
      setLoading(true);
      const response = await fetch(`/api/admin/products/${selectedProduct}/voice-attributes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        },
        body: JSON.stringify({
          cuisines: productCuisines,
          spiceLevel: productSpiceLevel,
          dietary: productDietary,
        }),
      });

      if (response.ok) {
        toast({ title: "Success", description: "Product attributes saved!" });
        fetchProducts();
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to save attributes", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // SETTINGS
  // ═════════════════════════════════════════════════════════════════════════════

  const fetchSettings = async () => {
    try {
      const response = await fetch("/api/admin/voice-ordering/settings", {
        headers: { Authorization: `Bearer ${localStorage.getItem("adminToken")}` },
      });
      if (response.ok) {
        const data = await response.json();
        setSettings(data);
      }
    } catch (error) {
      console.error("Failed to fetch settings:", error);
    }
  };

  const handleSaveSettings = async () => {
    try {
      setLoading(true);
      const response = await fetch("/api/admin/voice-ordering/settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
        },
        body: JSON.stringify(settings),
      });

      if (response.ok) {
        toast({ title: "Success", description: "Settings saved!" });
        setSettingsSaved(true);
        setTimeout(() => setSettingsSaved(false), 2000);
      }
    } catch (error) {
      toast({ title: "Error", description: "Failed to save settings", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═════════════════════════════════════════════════════════════════════════════

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Voice Ordering Management</h1>
        <Button onClick={fetchStats} variant="outline">Refresh Stats</Button>
      </div>

      {/* Stats Overview */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Transcriptions</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.totalTranscriptions}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Intent Extractions</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.totalIntentExtractions}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Product Searches</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.totalProductSearches}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Monthly Cost</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">${stats.monthlyApiCost.toFixed(2)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Avg Confidence</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{(stats.averageConfidence * 100).toFixed(0)}%</p>
          </CardContent>
        </Card>
      </div>

      {stats.monthlyApiCost > 800 && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-6 flex gap-3">
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-semibold text-red-900">Budget Alert</h3>
              <p className="text-sm text-red-800">
                Monthly API spend (${stats.monthlyApiCost.toFixed(2)}) is approaching budget limit of ${settings.monthlyApiBudget}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid grid-cols-5 w-full">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="cuisines">Cuisines</TabsTrigger>
          <TabsTrigger value="attributes">Attributes</TabsTrigger>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        {/* OVERVIEW TAB */}
        <TabsContent value="overview" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Voice Ordering Dashboard</CardTitle>
              <CardDescription>Real-time statistics and API usage</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 bg-blue-50 rounded-lg">
                  <p className="text-sm text-gray-600">Avg Confidence Score</p>
                  <p className="text-3xl font-bold text-blue-600">{(stats.averageConfidence * 100).toFixed(0)}%</p>
                </div>
                <div className="p-4 bg-green-50 rounded-lg">
                  <p className="text-sm text-gray-600">Total API Calls</p>
                  <p className="text-3xl font-bold text-green-600">{stats.totalTranscriptions + stats.totalIntentExtractions + stats.totalProductSearches}</p>
                </div>
              </div>
              <div className="p-4 bg-purple-50 rounded-lg">
                <p className="text-sm text-gray-600">System Status</p>
                <div className="flex items-center gap-2 mt-2">
                  <div className="h-3 w-3 bg-green-500 rounded-full animate-pulse"></div>
                  <p className="font-semibold">All Systems Operational</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* CUISINES TAB */}
        <TabsContent value="cuisines" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Manage Cuisines</CardTitle>
              <CardDescription>Add, edit, and delete cuisine types for voice search</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="border rounded-lg p-4 bg-slate-50">
                  <h3 className="font-semibold mb-3">{cuisineEditingId ? "Edit Cuisine" : "Add New Cuisine"}</h3>
                  <div className="space-y-3">
                    <Input
                      placeholder="Cuisine name (e.g., North Indian)"
                      value={cuisineFormData.name}
                      onChange={(e) => setCuisineFormData({ ...cuisineFormData, name: e.target.value })}
                      disabled={loading}
                    />
                    <Textarea
                      placeholder="Description..."
                      value={cuisineFormData.description}
                      onChange={(e) => setCuisineFormData({ ...cuisineFormData, description: e.target.value })}
                      disabled={loading}
                      rows={2}
                    />
                    <Input
                      type="number"
                      placeholder="Display order"
                      value={cuisineFormData.displayOrder}
                      onChange={(e) => setCuisineFormData({ ...cuisineFormData, displayOrder: parseInt(e.target.value) || 999 })}
                      disabled={loading}
                    />
                    <div className="flex gap-2">
                      {cuisineEditingId ? (
                        <>
                          <Button onClick={() => handleUpdateCuisine(cuisineEditingId)} disabled={loading} className="flex-1">
                            Update Cuisine
                          </Button>
                          <Button onClick={() => setCuisineEditingId(null)} variant="outline" disabled={loading} className="flex-1">
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button onClick={handleAddCuisine} disabled={loading} className="gap-2 flex-1">
                          <Plus className="h-4 w-4" /> Add Cuisine
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {cuisines.length === 0 ? (
                    <p className="text-sm text-gray-500 italic text-center py-4">No cuisines yet</p>
                  ) : (
                    cuisines.map((c) => (
                      <div key={c.id} className="flex items-center justify-between border rounded-lg p-3 hover:bg-slate-50">
                        <div className="flex-1">
                          <h4 className="font-semibold">{c.name}</h4>
                          <p className="text-sm text-gray-600">{c.description || "No description"}</p>
                        </div>
                        <div className="flex gap-2">
                          <Button onClick={() => { setCuisineEditingId(c.id); setCuisineFormData({ name: c.name, description: c.description, displayOrder: c.displayOrder || 999 }); }} variant="outline" size="sm">
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button onClick={() => handleDeleteCuisine(c.id)} variant="outline" size="sm" className="text-red-600">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ATTRIBUTES TAB */}
        <TabsContent value="attributes" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Spice Levels */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Spice Levels</CardTitle>
                <CardDescription>Manage spice intensity levels</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <Input placeholder="Spice name" value={spiceFormData.name} onChange={(e) => setSpiceFormData({ ...spiceFormData, name: e.target.value })} disabled={loading} />
                  <Input type="number" placeholder="Level (1-5)" value={spiceFormData.level} onChange={(e) => setSpiceFormData({ ...spiceFormData, level: parseInt(e.target.value) || 1 })} disabled={loading} />
                  <Input placeholder="Icon name" value={spiceFormData.iconName} onChange={(e) => setSpiceFormData({ ...spiceFormData, iconName: e.target.value })} disabled={loading} />
                  <Button onClick={handleAddSpiceLevel} disabled={loading} className="w-full"><Plus className="h-4 w-4 mr-2" /> Add</Button>
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {spiceLevels.map((s) => (
                    <div key={s.id} className="flex items-center justify-between p-2 border rounded bg-gray-50">
                      <div>
                        <p className="font-semibold text-sm">{s.name}</p>
                        <p className="text-xs text-gray-600">Level: {s.level}</p>
                      </div>
                      <Button onClick={() => handleDeleteSpiceLevel(s.id)} variant="ghost" size="sm" className="text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Dietary */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Dietary Types</CardTitle>
                <CardDescription>Manage dietary classifications</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <Input placeholder="Dietary name" value={dietaryFormData.name} onChange={(e) => setDietaryFormData({ ...dietaryFormData, name: e.target.value })} disabled={loading} />
                  <Input placeholder="Description" value={dietaryFormData.description} onChange={(e) => setDietaryFormData({ ...dietaryFormData, description: e.target.value })} disabled={loading} />
                  <Input placeholder="Icon name" value={dietaryFormData.iconName} onChange={(e) => setDietaryFormData({ ...dietaryFormData, iconName: e.target.value })} disabled={loading} />
                  <Button onClick={handleAddDietary} disabled={loading} className="w-full"><Plus className="h-4 w-4 mr-2" /> Add</Button>
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {dietary.map((d) => (
                    <div key={d.id} className="flex items-center justify-between p-2 border rounded bg-gray-50">
                      <p className="font-semibold text-sm">{d.name}</p>
                      <Button onClick={() => handleDeleteDietary(d.id)} variant="ghost" size="sm" className="text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* PRODUCTS TAB */}
        <TabsContent value="products" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Assign Voice Attributes to Products</CardTitle>
              <CardDescription>Link cuisines, spice levels, and dietary to products</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Product List */}
                <div className="border rounded-lg p-4">
                  <h4 className="font-semibold mb-3">Products ({products.length})</h4>
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {products.map((p) => (
                      <div key={p.id} onClick={() => handleSelectProduct(p.id)} className={`p-3 rounded cursor-pointer transition-colors ${selectedProduct === p.id ? "bg-blue-100 border-blue-300 border" : "bg-gray-50 hover:bg-gray-100"}`}>
                        <p className="font-semibold text-sm">{p.name}</p>
                        <p className="text-xs text-gray-600">{p.cuisines?.length || 0} cuisines</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Attributes Selection */}
                {selectedProduct && (
                  <div className="lg:col-span-2 space-y-4">
                    <div>
                      <label className="block text-sm font-medium mb-2">Cuisines</label>
                      <div className="space-y-2 max-h-48 overflow-y-auto border rounded-lg p-3">
                        {cuisines.map((c) => (
                          <label key={c.id} className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={productCuisines.includes(c.id)} onChange={(e) => {
                              if (e.target.checked) {
                                setProductCuisines([...productCuisines, c.id]);
                              } else {
                                setProductCuisines(productCuisines.filter(id => id !== c.id));
                              }
                            }} />
                            <span className="text-sm">{c.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">Spice Level</label>
                      <select value={productSpiceLevel} onChange={(e) => setProductSpiceLevel(e.target.value)} className="w-full border rounded px-3 py-2">
                        <option value="">Select spice level</option>
                        {spiceLevels.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-2">Dietary</label>
                      <div className="space-y-2 max-h-48 overflow-y-auto border rounded-lg p-3">
                        {dietary.map((d) => (
                          <label key={d.id} className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={productDietary.includes(d.id)} onChange={(e) => {
                              if (e.target.checked) {
                                setProductDietary([...productDietary, d.id]);
                              } else {
                                setProductDietary(productDietary.filter(id => id !== d.id));
                              }
                            }} />
                            <span className="text-sm">{d.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <Button onClick={handleSaveProductAttributes} disabled={loading} className="w-full"><CheckCircle className="h-4 w-4 mr-2" /> Save Attributes</Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* SETTINGS TAB */}
        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Voice Ordering Configuration</CardTitle>
              <CardDescription>Rate limits and API budget settings</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Daily Transcription Limit (per user)</label>
                  <Input type="number" value={settings.dailyTranscriptionLimit} onChange={(e) => setSettings({ ...settings, dailyTranscriptionLimit: parseInt(e.target.value) || 0 })} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Daily Intent Extraction Limit (per user)</label>
                  <Input type="number" value={settings.dailyIntentExtractionLimit} onChange={(e) => setSettings({ ...settings, dailyIntentExtractionLimit: parseInt(e.target.value) || 0 })} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Daily Search Limit (per user)</label>
                  <Input type="number" value={settings.dailySearchLimit} onChange={(e) => setSettings({ ...settings, dailySearchLimit: parseInt(e.target.value) || 0 })} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2">Monthly API Budget ($)</label>
                  <Input type="number" value={settings.monthlyApiBudget} onChange={(e) => setSettings({ ...settings, monthlyApiBudget: parseInt(e.target.value) || 0 })} />
                </div>
              </div>

              <div className="p-4 bg-blue-50 rounded-lg">
                <p className="text-sm text-blue-900">
                  <strong>Current Usage:</strong> ${stats.monthlyApiCost.toFixed(2)} / ${settings.monthlyApiBudget}
                </p>
              </div>

              {settingsSaved && (
                <div className="p-3 bg-green-100 text-green-700 rounded-lg flex items-center gap-2">
                  <CheckCircle className="h-5 w-5" />
                  Settings saved successfully!
                </div>
              )}

              <Button onClick={handleSaveSettings} disabled={loading} className="w-full"><Settings className="h-4 w-4 mr-2" /> Save Settings</Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
