import { WorkforceEmailSignIn } from "@/components/WorkforceEmailSignIn";
import { PortalEntry } from "@/components/PortalEntry";

import { useState } from "react";
import { useLocation } from "wouter";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { LogIn } from "lucide-react";

export default function DeliveryLogin() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  function finishLogin(data: { token: string; deliveryPerson: { id: string; name: string } }) {
    if (!data.token || !data.deliveryPerson?.id) throw new Error("Invalid response from server");
    localStorage.setItem("deliveryToken", data.token);
    localStorage.setItem("deliveryPersonId", data.deliveryPerson.id);
    localStorage.setItem("deliveryPersonName", data.deliveryPerson.name);
    toast({ title: "Login successful", description: `Welcome back, ${data.deliveryPerson.name}!` });
    setLocation("/delivery/dashboard");
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const response = await api.post("/api/delivery/login", { phone, password });
      finishLogin(response.data);
    } catch (error: any) {
      console.error("[DELIVERY-LOGIN] ❌ Login failed:", error);
      toast({
        title: "Login failed",
        description: error?.response?.data?.message || "Invalid phone number or password",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return <PortalEntry rider>
    <form onSubmit={handleLogin} className="space-y-4">
              {/* Phone Field */}
              <div className="space-y-2">
                <Label htmlFor="phone" className="text-xs md:text-sm font-medium">
                  Phone Number
                </Label>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="Enter your phone number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={isLoading}
                  className="text-xs md:text-sm h-9 md:h-10"
                  data-testid="input-phone"
                />
              </div>

              {/* Password Field */}
              <div className="space-y-2">
                <Label htmlFor="password" className="text-xs md:text-sm font-medium">
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="text-xs md:text-sm h-9 md:h-10"
                  data-testid="input-password"
                />
              </div>

              {/* Login Button */}
              <Button
                type="submit"
                className="w-full h-10 md:h-11 text-xs md:text-sm font-medium mt-6"
                disabled={isLoading}
                data-testid="button-login"
              >
                <LogIn className="h-4 w-4 mr-2" />
                {isLoading ? "Logging in..." : "Login to Dashboard"}
              </Button>
            </form>
    <WorkforceEmailSignIn path="/api/delivery/auth/email-code" rider signedIn={finishLogin} />
  </PortalEntry>;
}
