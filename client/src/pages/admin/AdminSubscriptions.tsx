import { useQuery, useMutation } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/apiBase";
import { useState, useEffect, useMemo } from "react";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import type { Category, SubscriptionPlan, InsertSubscriptionPlan, Subscription } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { Plus, Pencil, Trash2, Calendar, Users, Settings2, Pause, Play, Package, Clock, Truck, CheckCircle, AlertCircle, TrendingDown, Eye, ChevronDown } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertSubscriptionPlanSchema } from "@shared/schema";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import AdminCustomSubscriptions from "./AdminCustomSubscriptions";

const DAYS_OF_WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

import { AdminSubscriptionRiderSettlement } from "@/components/admin/AdminSubscriptionRiderSettlement";

export default function AdminSubscriptions() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [selectedDays, setSelectedDays] = useState<string[]>([]);
  const [currentFrequency, setCurrentFrequency] = useState<string>("daily");
  const [expandedAdminSection, setExpandedAdminSection] = useState<string | null>(null);

  // Subscription management modals
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [selectedSubscription, setSelectedSubscription] = useState<Subscription | null>(null);
  const [adjustDeliveries, setAdjustDeliveries] = useState(0);
  const [adjustReason, setAdjustReason] = useState("");
  const [newStatus, setNewStatus] = useState("");
  const [newDeliveryDate, setNewDeliveryDate] = useState("");

  // Chef assignment modal
  const [chefAssignmentModalOpen, setChefAssignmentModalOpen] = useState(false);
  const [subscriptionForChefAssignment, setSubscriptionForChefAssignment] = useState<Subscription | null>(null);
  const [selectedChefId, setSelectedChefId] = useState<string>("");

  // ── Chef Unavailability Actions state ──────────────────────────────────────
  const [reassignModalOpen, setReassignModalOpen] = useState(false);
  const [skipConfirmOpen, setSkipConfirmOpen] = useState(false);
  const [selectedAction, setSelectedAction] = useState<any>(null);
  const [selectedReplacementChefId, setSelectedReplacementChefId] = useState<string>("");

  // Today's deliveries modal
  const [todaysDeliveriesOpen, setTodaysDeliveriesOpen] = useState(false);
  const [deletingSubscription, setDeletingSubscription] = useState<Subscription | null>(null);

  const token = localStorage.getItem("adminToken");

  // ── Chef Unavailability Actions ──────────────────────────────────────────
  const { data: unavailabilityActions = [], refetch: refetchActions } = useQuery<any[]>({
    queryKey: ["/api/admin/unavailability-actions"],
    queryFn: async () => {
      const res = await fetch(getApiUrl("/api/admin/unavailability-actions"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
    refetchInterval: 60_000,
    enabled: !!token,
  });

  const { data: actionCountData } = useQuery<{ pendingCount: number }>({
    queryKey: ["/api/admin/unavailability-actions/count"],
    queryFn: async () => {
      const res = await fetch(getApiUrl("/api/admin/unavailability-actions/count"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
    refetchInterval: 60_000,
    enabled: !!token,
  });
  const pendingActionsCount: number = actionCountData?.pendingCount ?? 0;

  const { data: availableChefs = [] } = useQuery<any[]>({
    queryKey: ["/api/admin/available-chefs", selectedAction?.originalChefId],
    queryFn: async () => {
      const params = selectedAction?.originalChefId ? `?excludeChefId=${selectedAction.originalChefId}` : "";
      const res = await fetch(getApiUrl(`/api/admin/available-chefs${params}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
    enabled: reassignModalOpen && !!token,
  });

  const reassignMutation = useMutation({
    mutationFn: async ({ deliveryLogId, replacementChefId }: { deliveryLogId: string; replacementChefId: string }) => {
      const res = await fetch(getApiUrl(`/api/admin/delivery-actions/${deliveryLogId}/reassign`), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ replacementChefId }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw Object.assign(new Error(err.message ?? "Failed"), { status: res.status });
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Delivery reassigned successfully" });
      setReassignModalOpen(false);
      setSelectedAction(null);
      setSelectedReplacementChefId("");
      refetchActions();
    },
    onError: (err: any) => {
      if (err.status === 409) toast({ title: "Already actioned", description: err.message, variant: "destructive" });
      else toast({ title: "Reassignment failed", variant: "destructive" });
    },
  });

  const skipMutation = useMutation({
    mutationFn: async (deliveryLogId: string) => {
      const res = await fetch(getApiUrl(`/api/admin/delivery-actions/${deliveryLogId}/skip`), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json();
        throw Object.assign(new Error(err.message ?? "Failed"), { status: res.status });
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Delivery platform-skipped. Subscription extended by 1 day." });
      setSkipConfirmOpen(false);
      setSelectedAction(null);
      refetchActions();
    },
    onError: (err: any) => {
      if (err.status === 409) toast({ title: "Already actioned", description: err.message, variant: "destructive" });
      else toast({ title: "Skip failed", variant: "destructive" });
    },
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["/api/admin", "categories"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/categories"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch categories");
      return response.json();
    },
    enabled: !!token,
  });

  const { data: plans, isLoading } = useQuery<SubscriptionPlan[]>({
    queryKey: ["/api/admin", "subscription-plans"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/subscription-plans"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch subscription plans");
      return response.json();
    },
    enabled: !!token,
  });

  const { data: subscriptions = [], isLoading: subscriptionsLoading } = useQuery<any[]>({
    queryKey: ["/api/admin", "subscriptions"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/subscriptions"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch subscriptions");
      return response.json();
    },
    enabled: !!token,
  });

  // Fetch overdue preparations
  const { data: overduePreparations = [] } = useQuery<any[]>({
    queryKey: ["/api/admin/subscriptions/overdue-preparations"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/subscriptions/overdue-preparations"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch overdue preparations");
      return response.json();
    },
    enabled: !!token,
    refetchInterval: 5 * 60 * 1000, // Refetch every 5 minutes
  });

  // PHASE 3: Fetch missed deliveries
  const [missedDeliveriesFilter, setMissedDeliveriesFilter] = useState({ dateFrom: "", dateTo: "", chefId: "" });
  const { data: missedDeliveries, isLoading: missedDeliveriesLoading } = useQuery<any>({
    queryKey: ["/api/admin/subscriptions/missed-deliveries", missedDeliveriesFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (missedDeliveriesFilter.dateFrom) params.append("dateFrom", missedDeliveriesFilter.dateFrom);
      if (missedDeliveriesFilter.dateTo) params.append("dateTo", missedDeliveriesFilter.dateTo);
      if (missedDeliveriesFilter.chefId) params.append("chefId", missedDeliveriesFilter.chefId);
      
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/missed-deliveries?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch missed deliveries");
      return response.json();
    },
    enabled: !!token,
    refetchInterval: 30 * 1000, // Refetch every 30 seconds
  });

  // PHASE 3: Fetch today's overview
  const { data: todayOverview, isLoading: todayOverviewLoading } = useQuery<any>({
    queryKey: ["/api/admin/subscriptions/today"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/subscriptions/today"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch today's overview");
      return response.json();
    },
    enabled: !!token,
    refetchInterval: 60 * 1000, // Refetch every minute
  });

  // Listen for reconnects / foregrounding to refetch subscriptions
  useEffect(() => {
    const handleReactivate = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        console.log("🔄 Admin Subscriptions: App returned online/foreground, refetching...");
        queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
        queryClient.invalidateQueries({ queryKey: ["/api/admin/subscriptions/missed-deliveries", missedDeliveriesFilter] });
        queryClient.invalidateQueries({ queryKey: ["/api/admin/subscriptions/today-deliveries"] });
        queryClient.invalidateQueries({ queryKey: ["/api/admin/subscriptions/overdue-preparations"] });
      }
    };

    document.addEventListener("visibilitychange", handleReactivate);
    window.addEventListener("online", handleReactivate);

    return () => {
      document.removeEventListener("visibilitychange", handleReactivate);
      window.removeEventListener("online", handleReactivate);
    };
  }, [missedDeliveriesFilter]);

  const { data: chefs } = useQuery<Array<{ id: string; name: string; isActive: boolean }>>({
    queryKey: ["/api/admin", "chefs"],
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/admin/chefs"), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch chefs");
      return response.json();
    },
    enabled: !!token,
  });

  const form = useForm<InsertSubscriptionPlan>({
    resolver: zodResolver(insertSubscriptionPlanSchema),
    defaultValues: {
      name: "",
      description: "",
      categoryId: "",
      sectionName: "",
      sectionOrder: 0,
      frequency: "daily",
      price: 0,
      deliveryDays: [],
      items: [],
      isActive: true,
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: InsertSubscriptionPlan) => {
      const response = await fetch(getApiUrl("/api/admin/subscription-plans"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...data, deliveryDays: selectedDays }),
      });
      if (!response.ok) throw new Error("Failed to create subscription plan");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscription-plans"] });
      toast({ title: "Plan created", description: "Subscription plan created successfully" });
      setIsDialogOpen(false);
      form.reset();
      setSelectedDays([]);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create subscription plan", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: InsertSubscriptionPlan }) => {
      const response = await fetch(getApiUrl(`/api/admin/subscription-plans/${id}`), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...data, deliveryDays: selectedDays }),
      });
      if (!response.ok) throw new Error("Failed to update subscription plan");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscription-plans"] });
      toast({ title: "Plan updated", description: "Subscription plan updated successfully" });
      setIsDialogOpen(false);
      setEditingPlan(null);
      form.reset();
      setSelectedDays([]);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update subscription plan", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(getApiUrl(`/api/admin/subscription-plans/${id}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to delete subscription plan");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscription-plans"] });
      toast({ title: "Plan deleted", description: "Subscription plan deleted successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete subscription plan", variant: "destructive" });
    },
  });

  // Subscription adjustment mutation
  const adjustSubscriptionMutation = useMutation({
    mutationFn: async ({ subscriptionId, data }: { subscriptionId: string; data: any }) => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/${subscriptionId}/adjust`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to adjust subscription");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
      toast({ title: "Adjusted", description: "Subscription adjusted successfully" });
      setAdjustModalOpen(false);
      setSelectedSubscription(null);
      resetAdjustmentForm();
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  // Assign chef/partner to subscription mutation
  const assignChefMutation = useMutation({
    mutationFn: async ({ subscriptionId, chefId }: { subscriptionId: string; chefId: string }) => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/${subscriptionId}/assign-chef`), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ chefId }),
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to assign chef");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/subscriptions/overdue-preparations"] }); // Invalidate overdue preparations as well
      toast({ title: "Chef Assigned", description: "Chef assigned to subscription successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  // Status change mutation
  const changeStatusMutation = useMutation({
    mutationFn: async ({ subscriptionId, status }: { subscriptionId: string; status: string }) => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/${subscriptionId}/status`), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error("Failed to change status");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
      toast({ title: "Status Changed", description: "Subscription status updated" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to change status", variant: "destructive" });
    },
  });

  // Delete subscription mutation
  const deleteSubscriptionMutation = useMutation({
    mutationFn: async (subscriptionId: string) => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/${subscriptionId}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to delete subscription");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
      toast({ title: "Deleted", description: "Subscription deleted successfully" });
      setDeletingSubscription(null);
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete subscription", variant: "destructive" });
    },
  });

  // Today's deliveries query
  const { data: todaysDeliveries } = useQuery({
    queryKey: ["/api/admin", "subscriptions", "today-deliveries"],
    queryFn: async () => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/today-deliveries`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch today's deliveries");
      return response.json();
    },
    enabled: !!token,
  });

  // Delivery status update mutation
  const updateDeliveryStatusMutation = useMutation({
    mutationFn: async ({ subscriptionId, status }: { subscriptionId: string; status: string }) => {
      const response = await fetch(getApiUrl(`/api/admin/subscriptions/${subscriptionId}/delivery-status`), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error("Failed to update delivery status");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions", "today-deliveries"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
      toast({ title: "Updated", description: "Delivery status updated" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update delivery status", variant: "destructive" });
    },
  });

  const resetAdjustmentForm = () => {
    setAdjustDeliveries(0);
    setAdjustReason("");
    setNewStatus("");
    setNewDeliveryDate("");
  };

  const openAdjustModal = (subscription: Subscription) => {
    setSelectedSubscription(subscription);
    setNewStatus(subscription.status);
    // Only set delivery date if it's valid (matches backend: 1980-2100)
    if (subscription.nextDeliveryDate) {
      try {
        const dateObj = typeof subscription.nextDeliveryDate === 'string' 
          ? new Date(subscription.nextDeliveryDate) 
          : new Date(subscription.nextDeliveryDate);
        const timestamp = dateObj.getTime();
        const year = dateObj.getFullYear();
        if (!isNaN(timestamp) && year >= 1980 && year <= 2100) {
          setNewDeliveryDate(format(dateObj, "yyyy-MM-dd"));
        } else {
          setNewDeliveryDate(format(new Date(), "yyyy-MM-dd"));
        }
      } catch {
        setNewDeliveryDate(format(new Date(), "yyyy-MM-dd"));
      }
    } else {
      setNewDeliveryDate(format(new Date(), "yyyy-MM-dd"));
    }
    setAdjustModalOpen(true);
  };

  const handleAdjustSubmit = () => {
    if (!selectedSubscription) return;

    const data: any = {};
    if (adjustDeliveries !== 0) {
      data.deliveryAdjustment = adjustDeliveries;
    }
    if (adjustReason) {
      data.reason = adjustReason;
    }
    if (newStatus && newStatus !== selectedSubscription.status) {
      data.status = newStatus;
    }
    if (newDeliveryDate) {
      data.nextDeliveryDate = newDeliveryDate;
    }

    if (Object.keys(data).length === 0) {
      toast({ title: "No Changes", description: "Please make at least one adjustment", variant: "destructive" });
      return;
    }

    adjustSubscriptionMutation.mutate({ subscriptionId: selectedSubscription.id, data });
  };

  const handleEdit = (plan: SubscriptionPlan) => {
    setEditingPlan(plan);
    setSelectedDays(plan.deliveryDays as string[]);
    form.reset({
      name: plan.name,
      description: plan.description,
      categoryId: plan.categoryId,
      sectionName: plan.sectionName || "",
      sectionOrder: (plan as any).sectionOrder ?? 0,
      frequency: plan.frequency,
      price: plan.price,
      deliveryDays: plan.deliveryDays as string[],
      items: plan.items as Record<string, unknown>[],
      isActive: plan.isActive,
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = (data: InsertSubscriptionPlan) => {
    if (selectedDays.length === 0) {
      toast({ title: "Error", description: "Please select at least one delivery day", variant: "destructive" });
      return;
    }
    if (editingPlan) {
      updateMutation.mutate({ id: editingPlan.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const toggleDay = (day: string) => {
    setSelectedDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const toggleMonthDay = (day: number) => {
    const dayStr = String(day);
    setSelectedDays(prev =>
      prev.includes(dayStr) ? prev.filter(d => d !== dayStr) : [...prev, dayStr].sort((a, b) => parseInt(a) - parseInt(b))
    );
  };

  // Show ALL categories — admin knows which ones apply to subscriptions
  const eligibleCategories = categories || [];

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">Subscription Plans</h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">Manage subscription plans for Roti & Lunch categories</p>
          </div>
          <Dialog open={isDialogOpen} onOpenChange={(open) => { 
            setIsDialogOpen(open); 
            if (!open) { 
              setEditingPlan(null); 
              form.reset();
              setSelectedDays([]);
            } 
          }}>
            <DialogTrigger asChild>
              <Button data-testid="button-add-plan">
                <Plus className="w-4 h-4 mr-2" />
                Add Subscription Plan
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingPlan ? "Edit Subscription Plan" : "Add New Subscription Plan"}</DialogTitle>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Plan Name</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="e.g., Daily Roti Pack" data-testid="input-plan-name" />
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
                          <Textarea {...field} placeholder="Describe the subscription plan" data-testid="input-plan-description" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="sectionName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Section / Type</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            placeholder="e.g., Roti, Lunch, Dinner"
                            data-testid="input-plan-section"
                          />
                        </FormControl>
                        <FormDescription>
                          Use this to label the subscription type. Plans with the same section name are grouped together.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="sectionOrder"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Section Display Order</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="number"
                            min={0}
                            onChange={e => field.onChange(parseInt(e.target.value) || 0)}
                            placeholder="0"
                            data-testid="input-plan-section-order"
                          />
                        </FormControl>
                        <FormDescription>
                          Controls the order this section appears on the subscription page. Lower number = shown first.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="categoryId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-plan-category">
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {eligibleCategories.map(cat => (
                              <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="frequency"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Frequency</FormLabel>
                        <Select 
                          onValueChange={(value) => {
                            field.onChange(value);
                            setCurrentFrequency(value);
                            // Auto-select all 7 days for weekly/monthly (they deliver daily)
                            if (value === "weekly" || value === "monthly") {
                              setSelectedDays([...DAYS_OF_WEEK]);
                            } else {
                              // For daily, also select all 7 days
                              setSelectedDays([...DAYS_OF_WEEK]);
                            }
                          }} 
                          value={field.value}
                        >
                          <FormControl>
                            <SelectTrigger data-testid="select-plan-frequency">
                              <SelectValue placeholder="Select frequency" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="daily">Daily</SelectItem>
                            <SelectItem value="weekly">Weekly</SelectItem>
                            <SelectItem value="monthly">Monthly</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Price (₹)</FormLabel>
                        <FormControl>
                          <Input 
                            {...field} 
                            type="number" 
                            onChange={e => field.onChange(parseInt(e.target.value))}
                            placeholder="299" 
                            data-testid="input-plan-price" 
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div>
                    <FormLabel>Delivery Days</FormLabel>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      {currentFrequency === "monthly" 
                        ? "Select delivery days (repeated daily for 30 days)"
                        : currentFrequency === "weekly"
                        ? "Select delivery days (repeated daily for 7 days)"
                        : "Select delivery days (daily)"
                      }
                    </p>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      {DAYS_OF_WEEK.map(day => (
                        <div key={day} className="flex items-center space-x-2">
                          <Switch
                            checked={selectedDays.includes(day)}
                            onCheckedChange={() => toggleDay(day)}
                            data-testid={`switch-day-${day}`}
                          />
                          <label className="text-sm capitalize">{day}</label>
                        </div>
                      ))}
                    </div>
                    {selectedDays.length > 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                        Selected: {selectedDays.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(", ")}
                      </p>
                    )}
                  </div>
                  <FormField
                    control={form.control}
                    name="isActive"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between">
                        <FormLabel>Active</FormLabel>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            data-testid="switch-plan-active"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <DialogFooter>
                    <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending} data-testid="button-save-plan">
                      {createMutation.isPending || updateMutation.isPending ? "Saving..." : editingPlan ? "Update" : "Create"}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>

        <Tabs defaultValue="plans" className="space-y-4">
          <TabsList className="grid w-full grid-cols-6">
            <TabsTrigger value="plans">Subscription Plans</TabsTrigger>
            <TabsTrigger value="active">Active Subscriptions</TabsTrigger>
            <TabsTrigger value="today">Today Overview</TabsTrigger>
            <TabsTrigger value="missed">Missed Deliveries</TabsTrigger>
            <TabsTrigger value="custom-requests">Custom Requests</TabsTrigger>
            <TabsTrigger value="unavailability-actions" className="relative">
              Unavailability Actions
              {pendingActionsCount > 0 && (
                <Badge variant="destructive" className="ml-1 text-xs px-1 py-0">{pendingActionsCount}</Badge>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="plans">
            {isLoading ? (
              <div className="space-y-3">
                {[...Array(3)].map((_, i) => (
                  <Card key={i} className="animate-pulse">
                    <CardContent className="p-4">
                      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/3 mb-3" />
                      <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-1/4" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : plans && plans.length > 0 ? (
              <div className="space-y-3">
                {/* Group plans by sectionName, sorted by sectionOrder */}
                {(() => {
                  const groupsMap = new Map<string, { sectionName: string; minOrder: number; plans: typeof plans }>();
                  plans.forEach(plan => {
                    const name = (plan.sectionName || "General").trim() || "General";
                    if (!groupsMap.has(name)) {
                      groupsMap.set(name, { sectionName: name, minOrder: (plan as any).sectionOrder ?? 0, plans: [] });
                    }
                    const g = groupsMap.get(name)!;
                    g.minOrder = Math.min(g.minOrder, (plan as any).sectionOrder ?? 0);
                    g.plans.push(plan);
                  });
                  const sorted = Array.from(groupsMap.values()).sort((a, b) => a.minOrder - b.minOrder || a.sectionName.localeCompare(b.sectionName));

                  return sorted.map((group, idx) => {
                    const isOpen = expandedAdminSection === null ? idx === 0 : expandedAdminSection === group.sectionName;
                    return (
                      <div key={group.sectionName} className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
                        {/* Section header */}
                        <button
                          type="button"
                          onClick={() => setExpandedAdminSection(isOpen ? `__none__${group.sectionName}` : group.sectionName)}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          <span className="flex-1 flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                              {group.sectionName}
                            </span>
                            <Badge variant="secondary" className="text-xs">
                              {group.plans.length} plan{group.plans.length !== 1 ? "s" : ""}
                            </Badge>
                            <Badge variant="outline" className="text-xs text-slate-400">
                              Order: {group.minOrder}
                            </Badge>
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                          />
                        </button>

                        {/* Collapsible plan cards */}
                        <div className={`overflow-hidden transition-all duration-300 ease-in-out ${isOpen ? "max-h-[8000px] opacity-100" : "max-h-0 opacity-0"}`}>
                          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {group.plans.map((plan: SubscriptionPlan) => (
                              <Card key={plan.id} data-testid={`card-plan-${plan.id}`} className="flex flex-col">
                                <CardHeader className="pb-2">
                                  <CardTitle className="text-sm flex items-center justify-between gap-2">
                                    <span className="font-semibold truncate">{plan.name}</span>
                                    <Badge variant={plan.isActive ? "default" : "secondary"} className="flex-shrink-0 text-xs">
                                      {plan.isActive ? "Active" : "Inactive"}
                                    </Badge>
                                  </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-2 flex-1">
                                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{plan.description}</p>
                                  <div className="flex items-center justify-between">
                                    <span className="text-xl font-bold text-primary">₹{plan.price}</span>
                                    <Badge variant="outline" className="capitalize text-xs">{plan.frequency}</Badge>
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {(plan.deliveryDays as string[]).map(day => (
                                      <Badge key={day} variant="secondary" className="text-xs capitalize">
                                        {day.slice(0, 3)}
                                      </Badge>
                                    ))}
                                  </div>
                                  <div className="flex gap-2 pt-1">
                                    <Button size="sm" variant="outline" className="flex-1" onClick={() => handleEdit(plan)} data-testid={`button-edit-${plan.id}`}>
                                      <Pencil className="w-3 h-3 mr-1" /> Edit
                                    </Button>
                                    <Button size="sm" variant="outline" className="text-red-500 hover:text-red-700 hover:border-red-300" onClick={() => deleteMutation.mutate(plan.id)} data-testid={`button-delete-${plan.id}`}>
                                      <Trash2 className="w-3 h-3" />
                                    </Button>
                                  </div>
                                </CardContent>
                              </Card>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            ) : (
              <Card>
                <CardContent className="text-center py-12">
                  <Calendar className="w-12 h-12 mx-auto mb-4 text-slate-400" />
                  <p className="text-slate-600 dark:text-slate-400">No subscription plans found. Click "Add Plan" to create one.</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="active">
            {/* Unavailable Chefs with Active Subscriptions */}
            {subscriptions?.filter(s => s.isPaid && s.status === "active" && s.chefId).length > 0 && (
              (() => {
                const unavailableChefSubscriptions = subscriptions.filter(s => {
                  if (!s.isPaid || s.status !== "active" || !s.chefId) return false;
                  const chef = chefs?.find(c => c.id === s.chefId);
                  return chef && !chef.isActive;
                });
                
                if (unavailableChefSubscriptions.length === 0) return null;

                const chefGroups = unavailableChefSubscriptions.reduce((acc, sub) => {
                  const chefId = sub.chefId!;
                  if (!acc[chefId]) {
                    acc[chefId] = {
                      chef: chefs?.find(c => c.id === chefId),
                      subscriptions: [] as any[],
                    };
                  }
                  acc[chefId].subscriptions.push(sub);
                  return acc;
                }, {} as Record<string, { chef: any; subscriptions: any[] }>);

                return (
                  <Card className="mb-6 border-red-500">
                    <CardHeader>
                      <CardTitle className="text-red-600 flex items-center gap-2">
                        <AlertCircle className="h-5 w-5" />
                        🔴 Unavailable Chefs with Active Subscriptions
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Chef</TableHead>
                            <TableHead>Subscriptions</TableHead>
                            <TableHead>Customers</TableHead>
                            <TableHead>Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {Object.entries(chefGroups).map(([chefId, group]) => {
                            // give the group a concrete type for TS
                            const { chef, subscriptions: subs } = group as { chef: any; subscriptions: any[] };
                            return (
                            <TableRow key={chefId} className="bg-red-50">
                              <TableCell>
                                <div>
                                  <Badge variant="destructive">{chef?.name || "Unknown Chef"}</Badge>
                                  <div className="text-xs text-muted-foreground mt-1">Status: Unavailable</div>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline">{subs.length} active subscription{subs.length > 1 ? 's' : ''}</Badge>
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  {subs.slice(0, 3).map((s: any) => (
                                    <div key={s.id} className="text-sm">{s.customerName}</div>
                                  ))}
                                  {subs.length > 3 && (
                                    <div className="text-xs text-muted-foreground">+{subs.length - 3} more</div>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell>
                                <div className="text-xs text-amber-600 font-medium mb-2">
                                  Please reassign these subscriptions to available chefs
                                </div>
                                {subs.map((s: any) => (
                                  <div key={s.id} className="mb-2">
                                    <Select
                                      onValueChange={(newChefId) => {
                                        assignChefMutation.mutate({
                                          subscriptionId: s.id,
                                          chefId: newChefId,
                                        });
                                      }}
                                    >
                                      <SelectTrigger className="h-8 text-xs">
                                        <SelectValue placeholder={`Reassign ${s.customerName}`} />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {chefs?.filter(c => c.id !== chefId && c.isActive).map((c: any) => (
                                          <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                ))}
                              </TableCell>
                            </TableRow>
                          );
                          })}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                );
              })()
            )}

            {/* Overdue Chef Preparations */}
            {overduePreparations.length > 0 && (
              <Card className="mb-6 border-red-500">
                <CardHeader>
                  <CardTitle className="text-red-600 flex items-center gap-2">
                    <AlertCircle className="h-5 w-5" />
                    ⚠️ Overdue Chef Preparations - Reassignment Needed
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Customer</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead>Current Chef</TableHead>
                        <TableHead>Expected Prep Time</TableHead>
                        <TableHead>Delivery Time</TableHead>
                        <TableHead>Overdue By</TableHead>
                        <TableHead>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {overduePreparations.map((item) => (
                        <TableRow key={item.subscriptionId} className="bg-red-50">
                          <TableCell>
                            <div>{item.customerName}</div>
                            <div className="text-xs text-muted-foreground">{item.phone}</div>
                          </TableCell>
                          <TableCell>{item.planName}</TableCell>
                          <TableCell>
                            <Badge variant="destructive">{item.chefName}</Badge>
                          </TableCell>
                          <TableCell>{item.expectedPrepTime}</TableCell>
                          <TableCell>{item.deliveryTime}</TableCell>
                          <TableCell>
                            <Badge variant="destructive">{item.minutesOverdue} min</Badge>
                          </TableCell>
                          <TableCell>
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button size="sm" variant="destructive">
                                  Reassign Chef
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle>Reassign Chef</DialogTitle>
                                </DialogHeader>
                                <Select
                                  onValueChange={(value) => {
                                    assignChefMutation.mutate({
                                      subscriptionId: item.subscriptionId,
                                      chefId: value,
                                    });
                                  }}
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="Select a new chef" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {chefs
                                      ?.filter((c) => c.id !== item.chefId && c.isActive)
                                      .map((chef) => (
                                        <SelectItem key={chef.id} value={chef.id}>
                                          {chef.name}
                                        </SelectItem>
                                      ))}
                                  </SelectContent>
                                </Select>
                              </DialogContent>
                            </Dialog>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}

            {/* Pending Payment Verification Section */}
            {subscriptions?.filter(s => !s.isPaid && s.paymentTransactionId).length ? (
              <Card className="mb-6 border-amber-200 dark:border-amber-800">
                <CardHeader className="bg-amber-50 dark:bg-amber-900/20">
                  <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                    <Users className="w-5 h-5" />
                    Pending Payment Verification ({subscriptions?.filter(s => !s.isPaid && s.paymentTransactionId).length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <div className="space-y-4">
                    {subscriptions?.filter(s => !s.isPaid && s.paymentTransactionId).map(sub => {
                      const plan = plans?.find(p => p.id === sub.planId);
                      return (
                        <div key={sub.id} className="border rounded-lg p-4 bg-amber-50/50 dark:bg-amber-900/10" data-testid={`subscription-pending-${sub.id}`}>
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 space-y-2">
                              <div className="flex items-center gap-2">
                                <h4 className="font-semibold">{sub.customerName}</h4>
                                <Badge variant="secondary">Awaiting Verification</Badge>
                              </div>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Plan: {plan?.name}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Phone: {sub.phone}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Address: {sub.address || "N/A"}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Amount: ₹{plan?.price}</p>
                              <div className="p-2 bg-slate-100 dark:bg-slate-800 rounded text-sm">
                                <span className="font-medium">Transaction ID: </span>
                                <span className="font-mono">{sub.paymentTransactionId}</span>
                              </div>
                              <p className="text-xs text-slate-500">
                                Submitted: {format(new Date(sub.createdAt), "PPP 'at' p")}
                              </p>
                            </div>
                            <div className="flex flex-col items-end gap-2">
                              <Button
                                onClick={async () => {
                                  const subscription = subscriptions.find((s: Subscription) => s.id === sub.id);
                                  
                                  // If no chef assigned, show chef selection modal
                                  if (!subscription?.chefId) {
                                    setSubscriptionForChefAssignment(subscription);
                                    setChefAssignmentModalOpen(true);
                                    return;
                                  }

                                  // Proceed with payment confirmation (chef already assigned)
                                  try {
                                    const response = await fetch(getApiUrl(`/api/admin/subscriptions/${sub.id}/confirm-payment`), {
                                      method: "POST",
                                      headers: {
                                        "Content-Type": "application/json",
                                        Authorization: `Bearer ${token}`,
                                      },
                                    });

                                    if (!response.ok) {
                                      const error = await response.json();
                                      throw new Error(error.message || "Failed to confirm payment");
                                    }

                                    queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
                                    toast({ 
                                      title: "Payment Verified ✅", 
                                      description: "Subscription activated successfully" 
                                    });
                                  } catch (error: any) {
                                    toast({ 
                                      title: "Error", 
                                      description: error.message || "Failed to confirm payment", 
                                      variant: "destructive" 
                                    });
                                  }
                                }}
                                data-testid={`button-confirm-payment-${sub.id}`}
                              >
                                Verify & Activate
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {/* Subscriptions Without Payment */}
            {subscriptions?.filter(s => !s.isPaid && !s.paymentTransactionId).length ? (
              <Card className="mb-6 border-red-200 dark:border-red-800">
                <CardHeader className="bg-red-50 dark:bg-red-900/20">
                  <CardTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
                    <Users className="w-5 h-5" />
                    Awaiting Payment ({subscriptions?.filter(s => !s.isPaid && !s.paymentTransactionId).length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <div className="space-y-4">
                    {subscriptions?.filter(s => !s.isPaid && !s.paymentTransactionId).map(sub => {
                      const plan = plans?.find(p => p.id === sub.planId);
                      return (
                        <div key={sub.id} className="border rounded-lg p-4" data-testid={`subscription-awaiting-${sub.id}`}>
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1">
                              <div className="flex items-center gap-2">
                                <h4 className="font-semibold">{sub.customerName}</h4>
                                <Badge variant="destructive">No Payment</Badge>
                              </div>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Plan: {plan?.name}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Phone: {sub.phone}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Address: {sub.address || "N/A"}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Amount: ₹{plan?.price}</p>
                              <p className="text-xs text-slate-500 mt-1">
                                Created: {format(new Date(sub.createdAt), "PPP 'at' p")}
                              </p>
                            </div>
                            <div className="text-xs text-muted-foreground text-right">
                              <p>User has not made payment yet</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {/* Today's Deliveries Quick Action */}
            <Card className="mb-6 border-blue-200 dark:border-blue-800">
              <CardHeader className="bg-blue-50 dark:bg-blue-900/20">
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                    <Truck className="w-5 h-5" />
                    Today's Subscription Deliveries
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setTodaysDeliveriesOpen(true)} data-testid="button-view-today-deliveries">
                    View All
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="text-center p-3 bg-muted rounded-md">
                    <p className="text-2xl font-bold">{todaysDeliveries?.scheduled || 0}</p>
                    <p className="text-xs text-muted-foreground">Scheduled</p>
                  </div>
                  <div className="text-center p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-md">
                    <p className="text-2xl font-bold text-yellow-600">{todaysDeliveries?.preparing || 0}</p>
                    <p className="text-xs text-muted-foreground">Preparing</p>
                  </div>
                  <div className="text-center p-3 bg-blue-50 dark:bg-blue-900/20 rounded-md">
                    <p className="text-2xl font-bold text-blue-600">{todaysDeliveries?.outForDelivery || 0}</p>
                    <p className="text-xs text-muted-foreground">Out for Delivery</p>
                  </div>
                  <div className="text-center p-3 bg-green-50 dark:bg-green-900/20 rounded-md">
                    <p className="text-2xl font-bold text-green-600">{todaysDeliveries?.delivered || 0}</p>
                    <p className="text-xs text-muted-foreground">Delivered</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Active Subscriptions */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5" />
                  Active Subscriptions ({subscriptions?.filter(s => s.isPaid).length || 0})
                </CardTitle>
              </CardHeader>
              <CardContent>
                {subscriptions?.filter(s => s.isPaid).length ? (
                  <div className="space-y-4">
                    {subscriptions?.filter(s => s.isPaid).map(sub => {
                      const plan = plans?.find(p => p.id === sub.planId);
                      return (
                        <div key={sub.id} className="border rounded-lg p-4" data-testid={`subscription-active-${sub.id}`}>
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-semibold">{sub.customerName}</h4>
                                <Badge variant={sub.status === "active" ? "default" : "secondary"}>
                                  {sub.status === "active" ? "Active" : sub.status === "paused" ? "Paused" : sub.status}
                                </Badge>
                                {sub.remainingDeliveries <= 3 && (
                                  <Badge variant="outline" className="border-yellow-500 text-yellow-600">
                                    Low Deliveries
                                  </Badge>
                                )}
                              </div>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Plan: {plan?.name}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Phone: {sub.phone}</p>
                              <p className="text-sm text-slate-600 dark:text-slate-400">Address: {sub.address}</p>
                              <div className="flex gap-4 mt-2 text-xs text-slate-500 flex-wrap">
                                <span>Next: {(() => {
                                  try {
                                    if (!sub.nextDeliveryDate) return "Not scheduled";
                                    const dateObj = typeof sub.nextDeliveryDate === 'string' 
                                      ? new Date(sub.nextDeliveryDate) 
                                      : new Date(sub.nextDeliveryDate);
                                    const timestamp = dateObj.getTime();
                                    // Match backend validation: accept dates from 1980 to 2100
                                    if (!isNaN(timestamp)) {
                                      const year = dateObj.getFullYear();
                                      if (year >= 1980 && year <= 2100) {
                                        return format(dateObj, "PPP");
                                      }
                                    }
                                    return "Not scheduled";
                                  } catch {
                                    return "Not scheduled";
                                  }
                                })()}</span>
                                <span>Time: {sub.nextDeliveryTime || "09:00"}</span>
                                <span>Remaining: {sub.remainingDeliveries}/{sub.totalDeliveries}</span>
                              </div>
                              {/* Partner Assignment */}
                              <div className="mt-3 p-2 bg-blue-50 dark:bg-blue-900/20 rounded border border-blue-200 dark:border-blue-800">
                                {sub.chefId ? (
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                                      👨‍🍳 Partner: {chefs?.find(c => c.id === sub.chefId)?.name || "Unknown"}
                                    </p>
                                    <Select
                                      value={sub.chefId}
                                      onValueChange={(chefId) => assignChefMutation.mutate({ subscriptionId: sub.id, chefId })}
                                    >
                                      <SelectTrigger className="h-7 w-32 text-xs">
                                        <SelectValue placeholder="Change" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {chefs?.filter(c => c.isActive).map(chef => (
                                          <SelectItem key={chef.id} value={chef.id}>{chef.name}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                                      ⚠️ No partner assigned
                                    </p>
                                    <Select
                                      onValueChange={(chefId) => assignChefMutation.mutate({ subscriptionId: sub.id, chefId })}
                                    >
                                      <SelectTrigger className="h-7 w-32 text-xs">
                                        <SelectValue placeholder="Assign" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {chefs?.filter(c => c.isActive).map(chef => (
                                          <SelectItem key={chef.id} value={chef.id}>{chef.name}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                              </div>
                              {sub.pauseStartDate && (
                                <div className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                                  Paused since: {format(new Date(sub.pauseStartDate), "PPP")}
                                  {sub.pauseResumeDate && ` • Auto-resume: ${format(new Date(sub.pauseResumeDate), "PPP")}`}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-col items-end gap-2">
                              <div className="text-right">
                                <p className="font-semibold text-primary">₹{plan?.price}</p>
                                <p className="text-xs text-slate-500">/{plan?.frequency === "daily" ? "day" : plan?.frequency === "weekly" ? "wk" : "mo"}</p>
                              </div>
                              <div className="flex gap-2 flex-wrap">
                                {/* Quick Status Toggle */}
                                {sub.status === "active" ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => changeStatusMutation.mutate({ subscriptionId: sub.id, status: "paused" })}
                                    disabled={changeStatusMutation.isPending}
                                    data-testid={`button-pause-${sub.id}`}
                                  >
                                    <Pause className="w-3 h-3" />
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => changeStatusMutation.mutate({ subscriptionId: sub.id, status: "active" })}
                                    disabled={changeStatusMutation.isPending}
                                    data-testid={`button-resume-${sub.id}`}
                                  >
                                    <Play className="w-3 h-3" />
                                  </Button>
                                )}
                                {/* Adjust Button */}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openAdjustModal(sub)}
                                  data-testid={`button-adjust-${sub.id}`}
                                >
                                  <Settings2 className="w-3 h-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDeletingSubscription(sub)}
                                  data-testid={`button-delete-${sub.id}`}
                                >
                                  <Trash2 className="w-3 h-3 text-red-600" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-center text-slate-600 dark:text-slate-400 py-8">No active subscriptions</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* PHASE 3: Today's Overview Tab */}
          <TabsContent value="today" className="space-y-4">
            {todayOverviewLoading ? (
              <Card>
                <CardContent className="flex items-center justify-center py-12">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </CardContent>
              </Card>
            ) : todayOverview ? (
              <>
                {/* Summary Stats */}
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-slate-600">Scheduled</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-blue-600">{todayOverview.summary?.scheduled || 0}</div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-slate-600">Preparing</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-yellow-600">{todayOverview.summary?.preparing || 0}</div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-slate-600">Out for Delivery</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-purple-600">{todayOverview.summary?.out_for_delivery || 0}</div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-slate-600">Delivered</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-green-600">{todayOverview.summary?.delivered || 0}</div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-slate-600 flex items-center gap-1">
                        <TrendingDown className="w-4 h-4 text-red-600" />
                        Missed
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-red-600">{todayOverview.summary?.missed || 0}</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Deliveries List */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Calendar className="w-5 h-5" />
                      Today's Subscription Deliveries ({todayOverview.summary?.total || 0} total)
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {todayOverview.deliveries && todayOverview.deliveries.length > 0 ? (
                      <div className="space-y-2">
                        {todayOverview.deliveries.map((delivery: any) => (
                          <div
                            key={delivery.logId}
                            className="border rounded-lg p-3 space-y-2 hover:shadow-sm transition-shadow"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm">{delivery.planName}</p>
                                <p className="text-xs text-muted-foreground">{delivery.customerName} • {delivery.chefName}</p>
                              </div>
                              <Badge
                                variant={
                                  delivery.status === "delivered"
                                    ? "default"
                                    : delivery.status === "missed"
                                    ? "destructive"
                                    : "secondary"
                                }
                              >
                                {delivery.status?.replace(/_/g, " ")}
                              </Badge>
                            </div>
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>{delivery.deliveryTime} • Remaining: {delivery.remainingDeliveries}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-center text-slate-600 dark:text-slate-400 py-8">No deliveries scheduled for today</p>
                    )}
                  </CardContent>
                </Card>
              </>
            ) : null}
          </TabsContent>

          {/* PHASE 3: Missed Deliveries Tab */}
          <TabsContent value="missed" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingDown className="w-5 h-5 text-red-600" />
                  Missed Deliveries Monitoring
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Filters */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div>
                    <Label className="text-xs font-medium mb-1 block">From Date</Label>
                    <Input
                      type="date"
                      value={missedDeliveriesFilter.dateFrom}
                      onChange={(e) => setMissedDeliveriesFilter({ ...missedDeliveriesFilter, dateFrom: e.target.value })}
                      className="text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-1 block">To Date</Label>
                    <Input
                      type="date"
                      value={missedDeliveriesFilter.dateTo}
                      onChange={(e) => setMissedDeliveriesFilter({ ...missedDeliveriesFilter, dateTo: e.target.value })}
                      className="text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-1 block">Chef</Label>
                    <Select value={missedDeliveriesFilter.chefId} onValueChange={(value) => setMissedDeliveriesFilter({ ...missedDeliveriesFilter, chefId: value })}>
                      <SelectTrigger className="text-sm">
                        <SelectValue placeholder="All Chefs" />
                      </SelectTrigger>
                      <SelectContent>
                        {chefs?.map((chef) => (
                          <SelectItem key={chef.id} value={chef.id}>
                            {chef.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMissedDeliveriesFilter({ dateFrom: "", dateTo: "", chefId: "" })}
                      className="w-full"
                    >
                      Clear Filters
                    </Button>
                  </div>
                </div>

                {/* Missed Deliveries List */}
                {missedDeliveriesLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : missedDeliveries?.data && missedDeliveries.data.length > 0 ? (
                  <>
                    <div className="text-sm text-muted-foreground mb-2">
                      Showing {missedDeliveries.data.length} of {missedDeliveries.total} missed deliveries
                    </div>
                    <div className="space-y-2 max-h-96 overflow-y-auto">
                      {missedDeliveries.data.map((delivery: any) => (
                        <div
                          key={delivery.logId}
                          className="border border-red-200 dark:border-red-900 rounded-lg p-3 bg-red-50 dark:bg-red-950/30 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-sm">{delivery.customerName}</p>
                              <p className="text-xs text-muted-foreground">
                                {delivery.chefId ? `Chef: ${delivery.chefId}` : "No Chef Assigned"}
                              </p>
                            </div>
                            <Badge variant="destructive" className="flex-shrink-0">MISSED</Badge>
                          </div>
                          <div className="text-xs space-y-1 border-t border-red-200 dark:border-red-900 pt-1">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Date:</span>
                              <span className="font-medium">{format(new Date(delivery.deliveryDate), "MMM d, yyyy")}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Time:</span>
                              <span className="font-medium">{delivery.deliveryTime || "N/A"}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Address:</span>
                              <span className="font-medium text-right">{delivery.address}</span>
                            </div>
                            {delivery.notes && (
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Notes:</span>
                                <span className="text-right italic">{delivery.notes}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Pagination info */}
                    {missedDeliveries.total > missedDeliveries.limit && (
                      <div className="text-xs text-muted-foreground pt-2 text-center">
                        Page {Math.floor(missedDeliveries.offset / missedDeliveries.limit) + 1} of {Math.ceil(missedDeliveries.total / missedDeliveries.limit)}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-center text-slate-600 dark:text-slate-400 py-8">No missed deliveries found</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="custom-requests" className="space-y-4">
            <AdminCustomSubscriptions />
          </TabsContent>

          <TabsContent value="unavailability-actions">
            <Card>
              <CardHeader>
                <CardTitle>Unavailability Actions</CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Scheduled deliveries affected by chef unavailability. Act on today's deliveries now — upcoming ones are shown in advance so you can plan ahead.
                </p>
              </CardHeader>
              <CardContent>
                {unavailabilityActions.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">No pending unavailability actions.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Chef</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead>Subscription</TableHead>
                        <TableHead>Delivery Date</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {unavailabilityActions.map((action: any) => {
                        const deliveryDate = action.deliveryDate ? new Date(action.deliveryDate) : null;
                        const todayStart = new Date(); todayStart.setHours(0,0,0,0);
                        const isToday = deliveryDate ? deliveryDate.toDateString() === todayStart.toDateString() : false;
                        const isUpcoming = deliveryDate ? deliveryDate > todayStart : false;
                        return (
                        <TableRow key={action.deliveryLogId} className={isToday ? "bg-amber-50 dark:bg-amber-950/30" : ""}>
                          <TableCell className="font-medium">{action.originalChefName}</TableCell>
                          <TableCell>{action.customerName ?? "—"}</TableCell>
                          <TableCell>{action.planName ?? "—"}</TableCell>
                          <TableCell className="font-mono text-xs">{action.subscriptionId?.slice(0, 8)}…</TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              <span>{deliveryDate ? format(deliveryDate, "dd MMM yyyy") : "—"}</span>
                              {isToday && <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 uppercase">Today — Act now</span>}
                              {isUpcoming && !isToday && <span className="text-[10px] font-semibold text-blue-500 dark:text-blue-400 uppercase">Upcoming</span>}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2">
                              <Button size="sm" variant="outline" onClick={() => { setSelectedAction(action); setReassignModalOpen(true); }}>
                                Reassign
                              </Button>
                              <Button size="sm" variant="destructive" onClick={() => { setSelectedAction(action); setSkipConfirmOpen(true); }}>
                                Platform Skip
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Subscription Adjustment Modal */}
      <Dialog open={adjustModalOpen} onOpenChange={(open) => {
        setAdjustModalOpen(open);
        if (!open) {
          setSelectedSubscription(null);
          resetAdjustmentForm();
        }
      }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adjust Subscription</DialogTitle>
            <DialogDescription>
              {selectedSubscription?.customerName} - {plans?.find(p => p.id === selectedSubscription?.planId)?.name}
            </DialogDescription>
          </DialogHeader>
          {selectedSubscription && <AdminSubscriptionRiderSettlement key={selectedSubscription.id} id={selectedSubscription.id} />}
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Add/Remove Deliveries</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAdjustDeliveries(prev => prev - 1)}
                >
                  -
                </Button>
                <Input
                  type="number"
                  value={adjustDeliveries}
                  onChange={(e) => setAdjustDeliveries(parseInt(e.target.value) || 0)}
                  className="text-center w-20"
                  data-testid="input-adjust-deliveries"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAdjustDeliveries(prev => prev + 1)}
                >
                  +
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Current: {selectedSubscription?.remainingDeliveries} → New: {(selectedSubscription?.remainingDeliveries || 0) + adjustDeliveries}
              </p>
            </div>

            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={newStatus} onValueChange={setNewStatus}>
                <SelectTrigger data-testid="select-adjust-status">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Next Delivery Date</Label>
              <Input
                type="date"
                value={newDeliveryDate}
                onChange={(e) => setNewDeliveryDate(e.target.value)}
                data-testid="input-adjust-date"
              />
            </div>

            <div className="space-y-2">
              <Label>Reason for Adjustment</Label>
              <Textarea
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Enter reason for this adjustment..."
                data-testid="input-adjust-reason"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleAdjustSubmit}
              disabled={adjustSubscriptionMutation.isPending}
              data-testid="button-save-adjustment"
            >
              {adjustSubscriptionMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Subscription Confirmation Dialog */}
      <Dialog open={!!deletingSubscription} onOpenChange={() => setDeletingSubscription(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Subscription</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the subscription for {deletingSubscription?.customerName}? 
              This action cannot be undone and will delete all associated delivery logs.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingSubscription(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletingSubscription && deleteSubscriptionMutation.mutate(deletingSubscription.id)}
              disabled={deleteSubscriptionMutation.isPending}
              data-testid="button-confirm-delete-subscription"
            >
              {deleteSubscriptionMutation.isPending ? "Deleting..." : "Delete Subscription"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Today's Deliveries Modal */}
      <Dialog open={todaysDeliveriesOpen} onOpenChange={setTodaysDeliveriesOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Today's Subscription Deliveries</DialogTitle>
            <DialogDescription>
              {format(new Date(), "EEEE, MMMM d, yyyy")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {todaysDeliveries?.deliveries?.length ? (
              todaysDeliveries.deliveries.map((delivery: any) => (
                <div key={delivery.id} className="border rounded-lg p-4" data-testid={`delivery-${delivery.id}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-semibold">{delivery.customerName}</h4>
                        <Badge variant={
                          delivery.status === "delivered" ? "default" :
                          delivery.status === "out_for_delivery" ? "secondary" :
                          delivery.status === "preparing" ? "outline" :
                          "secondary"
                        }>
                          {delivery.status?.replace(/_/g, " ") || "scheduled"}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">{delivery.address}</p>
                      <p className="text-sm text-muted-foreground">Phone: {delivery.phone}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Time: {delivery.time || "09:00"} | Plan: {delivery.planName}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant={delivery.status === "preparing" ? "default" : "outline"}
                        onClick={() => updateDeliveryStatusMutation.mutate({ 
                          subscriptionId: delivery.subscriptionId, 
                          status: "preparing" 
                        })}
                        disabled={updateDeliveryStatusMutation.isPending}
                        data-testid={`button-preparing-${delivery.id}`}
                      >
                        <Clock className="w-3 h-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant={delivery.status === "out_for_delivery" ? "default" : "outline"}
                        onClick={() => updateDeliveryStatusMutation.mutate({ 
                          subscriptionId: delivery.subscriptionId, 
                          status: "out_for_delivery" 
                        })}
                        disabled={updateDeliveryStatusMutation.isPending}
                        data-testid={`button-out-${delivery.id}`}
                      >
                        <Truck className="w-3 h-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant={delivery.status === "delivered" ? "default" : "outline"}
                        onClick={() => updateDeliveryStatusMutation.mutate({ 
                          subscriptionId: delivery.subscriptionId, 
                          status: "delivered" 
                        })}
                        disabled={updateDeliveryStatusMutation.isPending}
                        data-testid={`button-delivered-${delivery.id}`}
                      >
                        <CheckCircle className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-center text-muted-foreground py-8">
                No subscription deliveries scheduled for today
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTodaysDeliveriesOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Chef Assignment Modal */}
      <Dialog open={chefAssignmentModalOpen} onOpenChange={setChefAssignmentModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign Chef to Subscription</DialogTitle>
            <DialogDescription>
              {subscriptionForChefAssignment?.customerName} - {plans?.find(p => p.id === subscriptionForChefAssignment?.planId)?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="chef-select">Select Chef *</Label>
              <Select value={selectedChefId} onValueChange={setSelectedChefId}>
                <SelectTrigger id="chef-select">
                  <SelectValue placeholder="Choose a chef for this subscription" />
                </SelectTrigger>
                <SelectContent>
                  {chefs?.map(chef => (
                    <SelectItem key={chef.id} value={chef.id}>
                      {chef.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-muted-foreground">
              You can change the chef assignment later from the active subscriptions section.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setChefAssignmentModalOpen(false);
                setSubscriptionForChefAssignment(null);
                setSelectedChefId("");
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={!selectedChefId}
              onClick={async () => {
                if (!subscriptionForChefAssignment || !selectedChefId) return;

                try {
                  // First assign the chef
                  const assignResponse = await fetch(
                    getApiUrl(`/api/admin/subscriptions/${subscriptionForChefAssignment.id}/assign-chef`),
                    {
                      method: "PUT",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ chefId: selectedChefId }),
                    }
                  );

                  if (!assignResponse.ok) {
                    throw new Error("Failed to assign chef");
                  }

                  // Then confirm the payment
                  const paymentResponse = await fetch(
                    getApiUrl(`/api/admin/subscriptions/${subscriptionForChefAssignment.id}/confirm-payment`),
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                      },
                    }
                  );

                  if (!paymentResponse.ok) {
                    const error = await paymentResponse.json();
                    throw new Error(error.message || "Failed to confirm payment");
                  }

                  queryClient.invalidateQueries({ queryKey: ["/api/admin", "subscriptions"] });
                  toast({
                    title: "Success ✅",
                    description: "Chef assigned and subscription activated",
                  });

                  setChefAssignmentModalOpen(false);
                  setSubscriptionForChefAssignment(null);
                  setSelectedChefId("");
                } catch (error: any) {
                  toast({
                    title: "Error",
                    description: error.message || "Failed to assign chef or activate subscription",
                    variant: "destructive",
                  });
                }
              }}
            >
              Assign & Activate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Reassign delivery modal ── */}
      <Dialog open={reassignModalOpen} onOpenChange={open => { setReassignModalOpen(open); if (!open) { setSelectedAction(null); setSelectedReplacementChefId(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reassign Delivery</DialogTitle>
            <DialogDescription>
              Select a replacement chef for the delivery on{" "}
              {selectedAction?.deliveryDate ? format(new Date(selectedAction.deliveryDate), "dd MMM yyyy") : "—"}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {availableChefs.length === 0 && <p className="text-sm text-muted-foreground">No available chefs.</p>}
            {availableChefs.map((chef: any) => (
              <div
                key={chef.id}
                className={`p-3 rounded border cursor-pointer ${selectedReplacementChefId === chef.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                onClick={() => setSelectedReplacementChefId(chef.id)}
              >
                <p className="font-medium text-sm">{chef.name}</p>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReassignModalOpen(false)}>Cancel</Button>
            <Button
              disabled={!selectedReplacementChefId || reassignMutation.isPending}
              onClick={() => { if (selectedAction) reassignMutation.mutate({ deliveryLogId: selectedAction.deliveryLogId, replacementChefId: selectedReplacementChefId }); }}
            >
              {reassignMutation.isPending && <Loader2 className="animate-spin mr-2 h-4 w-4" />}
              Confirm Reassign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Platform skip confirmation ── */}
      <Dialog open={skipConfirmOpen} onOpenChange={open => { setSkipConfirmOpen(open); if (!open) setSelectedAction(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Platform Skip Delivery</DialogTitle>
            <DialogDescription>
              This will mark the delivery on{" "}
              {selectedAction?.deliveryDate ? format(new Date(selectedAction.deliveryDate), "dd MMM yyyy") : "—"}{" "}
              as skipped by the platform and extend the customer's subscription by 1 day. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSkipConfirmOpen(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={skipMutation.isPending}
              onClick={() => { if (selectedAction) skipMutation.mutate(selectedAction.deliveryLogId); }}
            >
              {skipMutation.isPending && <Loader2 className="animate-spin mr-2 h-4 w-4" />}
              Confirm Skip
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}