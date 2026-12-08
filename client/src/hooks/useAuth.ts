import { useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import api from "@/lib/apiClient";

// Centralized 401 error handler for all user types
export function handle401Error(userType: "user" | "admin" | "partner" | "delivery" = "user") {
  console.warn(`🔒 401 Unauthorized - Logging out ${userType}`);

  switch (userType) {
    case "user":
      localStorage.removeItem("userToken");
      localStorage.removeItem("userData");
      window.location.href = "/";
      break;
    case "admin":
      localStorage.removeItem("adminToken");
      window.location.href = "/admin/login";
      break;
    case "partner":
      localStorage.removeItem("partnerToken");
      localStorage.removeItem("partnerChefName");
      window.location.href = "/partner/login";
      break;
    case "delivery":
      localStorage.removeItem("deliveryToken");
      localStorage.removeItem("deliveryPersonName");
      window.location.href = "/delivery/login";
      break;
  }
}

interface User {
  addressBuilding?:string|null; addressStreet?:string|null; addressArea?:string|null; addressCity?:string|null; addressPincode?:string|null; addressLandmark?:string|null;
  locationSource?:string|null; locationPrecision?:string|null; locationConfirmed?:boolean; locationConfirmedAt?:string|null;
  phoneVerified?: boolean;
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  walletBalance: number;
  referralCode?: string;
  latitude?: number | null;
  longitude?: number | null;
  pendingBonus?: {
    amount: number;
    minOrderAmount: number;
    code?: string;
    referrerName?: string;
  };
}

interface UseAuthReturn {
  user: User | undefined;
  isLoading: boolean;
  error: Error | null;
  isAuthenticated: boolean;
  userToken: string | null;
  login: (phone: string, password: string) => Promise<any>;
  logout: () => void;
}

function readCustomerToken() {
  try { return localStorage.getItem("userToken"); } catch { return null; }
}

function subscribeCustomerSession(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("rotihai-customer-session", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("rotihai-customer-session", listener);
  };
}

export function useAuth(): UseAuthReturn {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();

  const userToken = useSyncExternalStore(subscribeCustomerSession, readCustomerToken, () => null);

  const { data: user, isLoading, error } = useQuery<User>({
    queryKey: ['/api/user/profile', userToken],
    queryFn: async () => {
      if (!userToken) {
        throw new Error('Not authenticated');
      }

      try {
        const response = await api.get('/api/user/profile', {
          headers: {
            'Authorization': `Bearer ${userToken}`
          }
        });
        return response.data;
      } catch (err: any) {
        if (err.response?.status === 401) {
          console.warn('🔒 401 Unauthorized - removing token');
          if (readCustomerToken() === userToken) handle401Error("user");
          throw new Error('Session expired');
        }
        console.error('❌ Failed to fetch user profile:', err.message);
        throw new Error('Failed to fetch user profile');
      }
    },
    retry: 1,  // ✅ Retry once on failure instead of no retries
    staleTime: 1000 * 60 * 5,
    enabled: !!userToken,
  });

  const isAuthenticated = user?.phoneVerified === true && !!userToken;

  const login = async (phone: string, password: string) => {
    try {
      const response = await api.post('/api/user/login', { phone, password });
      
      const data = response.data;
      
      // Store the access token (backend returns accessToken, not token)
      localStorage.setItem('userToken', data.accessToken);
      if (data.refreshToken) {
      localStorage.setItem('refreshToken', data.refreshToken);
    }
    if (data.user) {
      localStorage.setItem('userData', JSON.stringify(data.user));
    }

    // Invalidate and refetch the user profile
    await queryClient.invalidateQueries({ queryKey: ['/api/user/profile'] });

    return data;
    } catch (error: any) {
      throw new Error(error.response?.data?.message || 'Invalid phone number or password');
    }
  };

  const logout = () => {
    localStorage.removeItem('userToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('userData');
    window.dispatchEvent(new Event('rotihai-customer-session'));
    queryClient.invalidateQueries({ queryKey: ['/api/user/profile'] });
    setLocation('/');
  };

  return { 
    user: isAuthenticated ? user : undefined,
    isLoading, 
    error, 
    isAuthenticated,
    userToken: localStorage.getItem('userToken'),
    login,
    logout
  };
}