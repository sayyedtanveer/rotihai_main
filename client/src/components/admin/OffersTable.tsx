import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pencil, Trash2 } from "lucide-react";
import { formatRupees } from "@/lib/mockOfferData";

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

interface OffersTableProps {
  offers: Offer[];
  onEdit: (offer: Offer) => void;
  onDelete: (id: string) => void;
  isLoading?: boolean;
  emptyMessage?: string;
  onActivate?: (id: string) => void;
  onDeactivate?: (id: string) => void;
}

export function OffersTable({ offers, onEdit, onDelete, isLoading, emptyMessage = "No offers created yet", onActivate, onDeactivate }: OffersTableProps) {
  if (offers.length === 0) {
    return (
      <div className="border rounded-lg p-8 text-center">
        <p className="text-gray-500">{emptyMessage}</p>
      </div>
    );
  }

  const isOfferExpired = (validUntil: string) => new Date(validUntil) < new Date();
  const isOfferActive = (offer: Offer) => offer.isActive && !isOfferExpired(offer.validUntil);

  return (
    <div className="border rounded-lg overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="bg-gray-50 dark:bg-gray-900">
            <TableHead>Offer Name</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>Promo Price</TableHead>
            <TableHead>Quantity Tier</TableHead>
            <TableHead>Valid Period</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {offers.map((offer) => {
            const isExpired = isOfferExpired(offer.validUntil);
            const isActive = isOfferActive(offer);

            return (
              <TableRow key={offer.id} className={isExpired ? "bg-gray-50/50 dark:bg-gray-900/50" : ""}>
                <TableCell className="font-medium">
                  {offer.name || "Unnamed Offer"}
                </TableCell>
                <TableCell>{offer.productName || `Product ${offer.productId}`}</TableCell>
                <TableCell>
                  <span className="font-bold text-green-600">
                    {formatRupees(offer.promotionalPrice)}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="text-sm">
                    First <strong>{offer.maxDiscountedQuantity}</strong> @ {formatRupees(offer.promotionalPrice)}
                  </span>
                </TableCell>
                <TableCell className="text-sm">
                  <div>
                    {new Date(offer.validFrom).toLocaleDateString("en-IN")}
                  </div>
                  <div className="text-gray-500">
                    to {new Date(offer.validUntil).toLocaleDateString("en-IN")}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    {isActive && (
                      <Badge className="bg-green-600 hover:bg-green-700">Active</Badge>
                    )}
                    {isExpired && (
                      <Badge variant="destructive">Expired</Badge>
                    )}
                    {!offer.isActive && !isExpired && (
                      <Badge variant="outline">Inactive</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    {!offer.isActive && !isExpired && onActivate && (
                      <Button size="sm" variant="outline" disabled={isLoading} onClick={() => onActivate(offer.id)}>
                        Activate
                      </Button>
                    )}
                    {offer.isActive && onDeactivate && <Button size="sm" variant="outline" disabled={isLoading}
                      onClick={() => { if (confirm(`Deactivate "${offer.name}"?`)) onDeactivate(offer.id); }}>Deactivate</Button>}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => onEdit(offer)}
                      title="Edit offer"
                      disabled={isLoading}
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        if (confirm("Delete this offer?")) {
                          onDelete(offer.id);
                        }
                      }}
                      title="Delete offer"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20"
                      disabled={isLoading}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
