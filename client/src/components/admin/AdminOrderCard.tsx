import {ChefHat} from 'lucide-react';
import type {ReactNode} from 'react';
import type {Order} from '@shared/schema';
import {Card,CardContent,CardHeader} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription,SheetTrigger} from '@/components/ui/sheet';
import {SavedOrderBill} from '@/components/SavedOrderBill';
import {orderStatusLabel,orderMilestones,savedOrderBill,savedMoney,savedItemSummary,savedItemLine,savedOrderDate} from '@/lib/orderPresentation';

// Shared Admin presentation only; callers retain their existing operational actions.
export function AdminOrderCard({order,statusBadge,paymentBadge,children,delivery,actions,showCookingInstructions=false}:{order:Order;statusBadge:ReactNode;paymentBadge?:ReactNode;children:ReactNode;delivery:ReactNode;actions:ReactNode;showCookingInstructions?:boolean}){
 const bill=savedOrderBill(order),items=Array.isArray(order.items)?order.items:[];
 const cookingNotes=showCookingInstructions
  ? items.filter(item=>typeof item.specialInstructions==='string' && item.specialInstructions.trim())
  : [];
 return <Card className="flex min-w-0 flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 rounded-lg shadow-sm p-3 sm:p-4 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors border" data-testid={`card-admin-order-${order.id}`}>
  {/* Main Info Section - Responsive */}
  <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[auto_1fr_auto_auto] gap-3 sm:gap-4 items-start sm:items-center">
   {/* Order ID & Date */}
   <div className="min-w-0">
    <h2 className="font-semibold text-sm">#{ order.id.slice(0,8)}</h2>
    <p className="text-xs text-muted-foreground whitespace-nowrap">{savedOrderDate(order.createdAt)}</p>
   </div>

   {/* Customer & Items Info */}
   <div className="min-w-0 space-y-1">
    <div className="flex items-center gap-2 flex-wrap">
     <p className="font-medium text-sm">{order.customerName}</p>
     <p className="text-xs text-muted-foreground">·</p>
     <p className="text-xs text-muted-foreground">{order.phone}</p>
    </div>
    <p className="text-xs text-muted-foreground line-clamp-1">{savedItemSummary(items)}</p>
   </div>

   {/* Amount */}
   <div className="min-w-0 sm:text-right">
    <p className="text-lg font-semibold tabular-nums">{savedMoney(bill.totalPaise)}</p>
    <p className="text-xs text-muted-foreground">{bill.payment.totalLabel}</p>
   </div>

   {/* Status Badges */}
   <div className="flex gap-2 items-center flex-wrap">
    {statusBadge}
    {orderMilestones(order).prepared && ["prepared","accepted_by_delivery"].includes(order.status) && <Badge variant="outline">Kitchen ready</Badge>}
    {paymentBadge||<Badge variant="outline" className="whitespace-nowrap">{bill.payment.statusLabel}</Badge>}
   </div>
   {cookingNotes.length>0&&(
    <div className="min-w-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 sm:col-span-4" data-testid={`order-row-cooking-notes-${order.id}`}>
     <p className="flex items-center gap-1.5 text-xs font-semibold"><ChefHat aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/>Cooking instructions</p>
     <ul className="mt-1 space-y-1 text-xs leading-relaxed">
      {cookingNotes.map((item,index)=>(
       <li key={index} className="break-words whitespace-pre-wrap"><span className="font-medium">{item.name}{item.variantName&&' · '+item.variantName}</span>{' · '}{item.specialInstructions}</li>
      ))}
     </ul>
    </div>
   )}
  </div>

  {/* View Details Button */}
  <Sheet>
   <SheetTrigger asChild>
    <Button variant="outline" size="sm" className="shrink-0 w-full sm:w-auto" aria-label={`View details for order #${order.id.slice(0,8)}`} data-testid={`button-order-details-${order.id}`}>
     <span className="sm:hidden">View Details</span>
     <span className="hidden sm:inline">Details →</span>
    </Button>
   </SheetTrigger>
   <SheetContent className="w-full overflow-y-auto sm:max-w-3xl [&>button]:min-h-11 [&>button]:min-w-11" data-testid={`order-detail-panel-${order.id}`}>
    <SheetHeader className="pr-12"><SheetTitle className="break-all">Order #{order.id}</SheetTitle><SheetDescription>{orderStatusLabel(order)} · {savedOrderDate(order.createdAt)} · {order.chefName||'Kitchen unassigned'}</SheetDescription></SheetHeader>
    <div className="mt-7 grid min-w-0 gap-6 sm:grid-cols-2">
     <section className="min-w-0 space-y-3 sm:col-span-2"><h3 className="text-base font-semibold">Order summary</h3><div className="grid min-w-0 gap-4 sm:grid-cols-2 [&_button]:min-h-11">{children}</div></section>
     <section className="min-w-0 space-y-4"><h3 className="text-base font-semibold">Items ordered</h3>{!items.length&&<p className="text-sm text-muted-foreground">Item details not recorded.</p>}{items.map((item:any,index:number)=>{const line=savedItemLine(item);return <div key={index} className="flex min-w-0 justify-between gap-3 border-b pb-3 last:border-0"><div className="min-w-0 space-y-1"><p className="break-words text-sm font-medium">{item.name}{item.variantName?' · '+item.variantName:''}</p><p className="text-xs text-muted-foreground">{savedMoney(line.unitPaise)} each · Quantity {line.quantity??'not recorded'}</p>{item.specialInstructions&&<p className="break-words whitespace-pre-wrap text-xs text-amber-800 dark:text-amber-300">Special Cooking Instructions: {item.specialInstructions}</p>}</div><p className="shrink-0 text-sm font-medium tabular-nums">{savedMoney(line.linePaise)}</p></div>;})}</section>
     <section className="min-w-0 space-y-4"><h3 className="text-base font-semibold">Bill summary</h3><SavedOrderBill order={order}/></section>
     <section className="min-w-0 space-y-3 border-t pt-5 sm:col-span-2"><h3 className="text-base font-semibold">Delivery information</h3><div className="grid gap-4 sm:grid-cols-2">{delivery}{order.deliveryInstructions&&<p className="whitespace-pre-wrap text-sm"><strong>Delivery instructions</strong><br/>{order.deliveryInstructions}</p>}</div></section>
     <section className="min-w-0 space-y-3 border-t pt-5 sm:col-span-2 [&_button]:min-h-11 [&_[role=combobox]]:min-h-11"><h3 className="text-base font-semibold">Actions</h3>{actions}</section>
    </div>
   </SheetContent>
  </Sheet>
 </Card>;
}
