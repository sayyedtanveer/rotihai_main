import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { HybridPolicyMetadata, PolicyStatus } from "@/lib/adminHybridDelivery";

export function HybridPolicyFields({
  value, onChange, canApprove, disabled, hideDate,
}: {
  value: HybridPolicyMetadata;
  onChange: (value: HybridPolicyMetadata) => void;
  canApprove: boolean;
  disabled?: boolean;
  hideDate?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor={`${id}-status`}>Action for this version</Label>
        <Select
          value={value.status}
          onValueChange={(status: PolicyStatus) => onChange({ ...value, status })}
          disabled={disabled}
        >
          <SelectTrigger id={`${id}-status`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="draft">Save draft for review</SelectItem>
            {canApprove && <SelectItem value="approved">Approve version</SelectItem>}
            {canApprove && <SelectItem value="disabled">Disable policy</SelectItem>}
          </SelectContent>
        </Select>
      </div>
      {!hideDate && <div className="space-y-1">
        <Label htmlFor={`${id}-effective`}>Effective date and time (local)</Label>
        <Input
          id={`${id}-effective`}
          type="datetime-local"
          value={value.effectiveAt}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, effectiveAt: event.target.value })}
        />
      </div>}
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-reason`}>Reason for change</Label>
        <Input
          id={`${id}-reason`}
          value={value.reason}
          disabled={disabled}
          maxLength={500}
          onChange={(event) => onChange({ ...value, reason: event.target.value })}
        />
      </div>
    </div>
  );
}
