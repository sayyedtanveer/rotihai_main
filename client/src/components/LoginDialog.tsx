import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { CustomerPhoneVerification, saveCustomerSession } from "./CustomerPhoneVerification";

interface LoginDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess?: () => void;
  prefillPhone?: string;
}

export default function LoginDialog({isOpen, onClose, onLoginSuccess, prefillPhone}: LoginDialogProps) {
  const [phone, setPhone] = useState("");
  useEffect(() => {
    if (isOpen) setPhone((prefillPhone || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").slice(0, 10));
  }, [isOpen, prefillPhone]);

  return <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-md" data-testid="dialog-login">
      <DialogHeader>
        <DialogTitle>Sign in</DialogTitle>
        <DialogDescription>Verify your mobile number to access your account.</DialogDescription>
      </DialogHeader>
      <Label htmlFor="login-phone">Mobile number</Label>
      <Input id="login-phone" type="tel" autoComplete="tel-national" value={phone} maxLength={10}
        onChange={event => setPhone(event.target.value.replace(/\D/g, ""))}/>
      <CustomerPhoneVerification key={phone} phone={phone} onVerified={session => {
        saveCustomerSession(session);
        onClose();
        onLoginSuccess?.();
      }}/>
    </DialogContent>
  </Dialog>;
}
