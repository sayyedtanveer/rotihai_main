import type { Order } from "@shared/schema";
import { getHybridDelivery, hybridManaged } from "./hybridDeliveryEngine";
import { storage } from "./storage";

const activeDeliveryStatuses = new Set([
  "confirmed", "accepted_by_chef", "preparing", "prepared", "assigned",
  "accepted_by_delivery", "picked_up", "out_for_delivery",
]);

export async function canReadRiderPickup(order: Order, riderId: string): Promise<boolean> {
  if (!order.chefId || order.assignedTo !== riderId || !activeDeliveryStatuses.has(order.status)) return false;
  if (!hybridManaged(order)) return true;
  const execution = await getHybridDelivery(order.id);
  return !!execution && execution.state.riderId === riderId;
}

export async function riderHasPickupAtChef(riderId: string, chefId: string): Promise<boolean> {
  const orders = await storage.getOrdersByDeliveryPerson(riderId);
  for (const order of orders) {
    if (order.chefId === chefId && await canReadRiderPickup(order, riderId)) return true;
  }
  return false;
}

export function riderPickupView(chef: { name: string; address: string | null; latitude: number; longitude: number }) {
  return { name: chef.name, address: chef.address, latitude: chef.latitude, longitude: chef.longitude };
}
