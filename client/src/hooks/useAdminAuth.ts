import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import api from "@/lib/apiClient";
import { useQuery } from "@tanstack/react-query";

export function useVerifiedAdminSession() {
  const token = localStorage.getItem("adminToken");
  return useQuery({
    queryKey: ["admin", "verified-session", token],
    enabled: isValidJwtFormat(token),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async () => (await api.get<{ id: string; username: string; role: string; managed?: boolean; permissions?: string[] }>("/api/admin/auth/session")).data,
  });
}

// ✅ Validate that a string looks like a well-formed JWT (3 base64url segments)
function isValidJwtFormat(token: string | null): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    // Try to decode the header and payload
    atob(parts[0].replace(/-/g, "+").replace(/_/g, "/"));
    atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
    return true;
  } catch {
    return false;
  }
}

export function useAdminCapability(key: string) {
  const { data: session } = useVerifiedAdminSession();
  return !!session && (!session.managed || session.permissions?.includes(key) === true);
}

export function useAdminAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [admin, setAdmin] = useState<any | null>(null);
  const [, setLocation] = useLocation();

  useEffect(() => {
    const checkAuth = () => {
      const token = localStorage.getItem("adminToken");

      // ✅ If token exists but is malformed, clear it immediately
      if (token && !isValidJwtFormat(token)) {
        console.warn("[useAdminAuth] Malformed adminToken detected — clearing and redirecting to login");
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminUser");
        setIsAuthenticated(false);
        setAdmin(null);
        setIsLoading(false);
        return;
      }

      setIsAuthenticated(!!token);

      // Load admin user object (if any) from localStorage
      try {
        const adminJson = localStorage.getItem("adminUser");
        setAdmin(adminJson ? JSON.parse(adminJson) : null);
      } catch (e) {
        setAdmin(null);
      }

      setIsLoading(false);
    };

    checkAuth();

    // Auto-refresh admin token every 10 minutes
    const refreshToken = async () => {
      try {
        const response = await api.post("/api/admin/auth/refresh");
        if (response.status === 200 && response.data.accessToken) {
          // ✅ Only store valid token
          if (isValidJwtFormat(response.data.accessToken)) {
            localStorage.setItem("adminToken", response.data.accessToken);
          }
        }
      } catch (error) {
        console.error("Admin token refresh failed:", error);
      }
    };

    // Only start the refresh interval if a token actually exists
    const token = localStorage.getItem("adminToken");
    if (!token || !isValidJwtFormat(token)) return;

    const tokenRefreshInterval = setInterval(refreshToken, 10 * 60 * 1000);

    return () => clearInterval(tokenRefreshInterval);
  }, []);

  const logout = () => {
    localStorage.removeItem("adminToken");
    localStorage.removeItem("adminUser");
    setIsAuthenticated(false);
    setAdmin(null);
    setLocation("/admin/login");
  };

  return {
    isAuthenticated,
    isLoading,
    admin,
    logout,
  };
}

export async function adminApiRequest(url: string, options: RequestInit = {}) {
  const token = localStorage.getItem("adminToken");
  
  const headers: any = {
    "Content-Type": "application/json",
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  try {
    const method = (options.method as string || "GET").toUpperCase();
    let response;
    
    if (method === "GET") {
      response = await api.get(url, { headers });
    } else if (method === "POST") {
      const data = options.body ? JSON.parse(options.body as string) : undefined;
      response = await api.post(url, data, { headers });
    } else if (method === "PUT") {
      const data = options.body ? JSON.parse(options.body as string) : undefined;
      response = await api.put(url, data, { headers });
    } else if (method === "DELETE") {
      response = await api.delete(url, { headers });
    } else {
      const data = options.body ? JSON.parse(options.body as string) : undefined;
      response = await api.request({
        url,
        method,
        headers,
        data,
      });
    }
    
    return {
      ok: true,
      status: response.status,
      json: async () => response.data,
    } as Response;
  } catch (error: any) {
    if (error.response?.status === 401) {
      localStorage.removeItem("adminToken");
      localStorage.removeItem("adminUser");
      window.location.href = "/admin/login";
      throw new Error("Unauthorized");
    }
    throw error;
  }
}