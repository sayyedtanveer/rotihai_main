import AdminPasswordRecovery from "./AdminPasswordRecovery";
import { queryClient } from "@/lib/queryClient";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { adminLoginSchema, type AdminLogin } from "@shared/schema";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { ShieldCheck } from "lucide-react";

export default function AdminLogin() {
  const [passwordMode,setPasswordMode] = useState<"temporary"|"forgot"|null>(null);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<AdminLogin>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const onSubmit = async (data: AdminLogin) => {
    setIsLoading(true);
    try {
      const response = await api.post("/api/admin/auth/login", data);

      // Ensure token is trimmed of any whitespace
      if (response.data.passwordChangeRequired) { setPasswordMode("temporary"); return; }
      const cleanToken = (response.data.accessToken || "").trim();
      if (!cleanToken) {
        throw new Error("No authentication token received from server");
      }
      queryClient.clear();
      localStorage.setItem("adminToken", cleanToken);
      localStorage.setItem("adminUser", JSON.stringify(response.data.admin));

      toast({
        title: "Login successful",
        description: `Welcome back, ${response.data.admin.username}!`,
      });

      setLocation("/admin/dashboard");
    } catch (error: any) {
      const errorMessage = error.response?.data?.message || error.message || "Invalid credentials";
      toast({
        title: "Login failed",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (passwordMode) return <AdminPasswordRecovery mode={passwordMode} username={form.getValues("username")} temporaryPassword={form.getValues("password")} onBack={()=>{form.resetField("password");setPasswordMode(null);}}/>;
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-2">
          <div className="flex justify-center mb-2">
            <div className="p-3 bg-primary/10 rounded-full">
              <ShieldCheck className="w-10 h-10 text-primary" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold">Admin Portal</CardTitle>
          <CardDescription>Sign in to access the admin dashboard</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Username</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="text"
                        placeholder="Enter your username"
                        disabled={isLoading}
                        data-testid="input-username"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="password"
                        placeholder="Enter your password"
                        disabled={isLoading}
                        data-testid="input-password"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button
                type="submit"
                className="w-full"
                disabled={isLoading}
                data-testid="button-login"
              >
                {isLoading ? "Signing in..." : "Sign In"}
              </Button>
            </form>
            <Button type="button" variant="ghost" onClick={()=>setPasswordMode("forgot")}>Forgot password?</Button>
          </Form>

          <p className="mt-4 text-center text-sm text-muted-foreground">Contact an authorized administrator for account recovery.</p>
        </CardContent>
      </Card>
    </div>
  );
}
