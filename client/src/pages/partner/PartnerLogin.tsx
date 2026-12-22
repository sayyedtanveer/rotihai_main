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

export default function PartnerLogin() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  function finishLogin(data: { accessToken: string; partner: { chefId: string; chefName: string } }) {
    if (!data.accessToken || !data.partner) throw new Error("Invalid response from server");
    localStorage.setItem("partnerToken", data.accessToken);
    localStorage.setItem("partnerChefId", data.partner.chefId);
    localStorage.setItem("partnerChefName", data.partner.chefName || "Partner");
    toast({ title: "Login successful", description: `Welcome back, ${data.partner.chefName}!` });
    setLocation("/partner/dashboard");
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate inputs
    if (!username.trim()) {
      toast({
        title: "Validation error",
        description: "Please enter your username",
        variant: "destructive",
      });
      return;
    }

    if (!password) {
      toast({
        title: "Validation error",
        description: "Please enter your password",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);

    try {
      const response = await api.post("/api/partner/auth/login", {
        username: username.trim(),
        password
      });

      finishLogin(response.data);
    } catch (error: any) {
      toast({
        title: "Login failed",
        description: error.response?.data?.message || error.message || "Invalid username or password",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return <PortalEntry>
    <form onSubmit={handleLogin} className="space-y-4">
              {/* Username Field */}
              <div className="space-y-2">
                <Label htmlFor="username" className="text-xs md:text-sm font-medium">
                  Username
                </Label>
                <Input
                  id="username"
                  type="text"
                  placeholder="Enter your username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={isLoading}
                  className="text-xs md:text-sm h-9 md:h-10"
                  data-testid="input-username"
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
    <WorkforceEmailSignIn path="/api/partner/auth/email-code" signedIn={finishLogin} />
  </PortalEntry>;
}
