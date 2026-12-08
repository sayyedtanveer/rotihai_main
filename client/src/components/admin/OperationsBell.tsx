import { Bell } from "lucide-react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import api from "@/lib/apiClient";

const endpoint = "/api/admin/business-operations/notifications";
type Notification = { key: string; case_id: string; created_at: string; event: string; kind: "partner" | "rider"; read: boolean };
const statuses: Record<string, string> = {
  start_review: "Review started", request_correction: "Correction requested", reject: "Rejected",
  application_approved: "Approved, awaiting activation", application_active: "Activated", application_suspended: "Suspended",
};

export function OperationsBell({ adminId, unreadCount, existingLink }: {
  adminId: string | null; unreadCount: number; existingLink: string;
}) {
  const notifications = useQuery({
    queryKey: [endpoint, adminId], enabled: !!adminId, retry: false, refetchInterval: 10_000,
    queryFn: async () => (await api.get<{ unread: number; items: Notification[] }>(endpoint)).data,
  });
  const data = adminId && !notifications.isError ? notifications.data : undefined;
  if (!data) return <Button asChild variant="ghost" size="icon" className="relative" data-testid="button-notifications">
    <Link href={existingLink} aria-label="Notifications"><Bell size={20} />{unreadCount > 0 && <Count value={unreadCount} />}</Link>
  </Button>;
  const count = unreadCount + data.unread;
  return <Popover>
    <PopoverTrigger asChild><Button size="icon" variant="ghost" className="relative" aria-label="Notifications" data-testid="button-notifications">
      <Bell size={20} />{count > 0 && <Count value={count} />}
    </Button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1rem))]">
      <h2 className="font-semibold">Application notifications</h2>
      <div className="my-2 max-h-[55vh] divide-y overflow-y-auto">
        {data.items.length === 0 && <p className="py-3 text-sm text-muted-foreground">No application updates yet.</p>}
        {data.items.map(item => {
          const kind = item.kind === "rider" ? "Rider" : "Partner";
          const title = item.event === "submitted" ? "New " + kind + " Application — Awaiting Review"
            : item.event === "resubmitted" ? kind + " Application Resubmitted — Awaiting Review"
              : kind + " Application — " + (statuses[item.event] ?? item.event);
          return <Link key={item.key} href={"/admin/onboarding-drafts?view=" + item.kind + "-readiness&case=" + item.case_id}
            className="block rounded p-2 hover:bg-muted focus-visible:outline" onClick={() => {
              if (!item.read) void api.post(endpoint + "/read", { key: item.key }).then(() => notifications.refetch()).catch(() => {});
            }}>
            <span className={item.read ? "text-sm" : "text-sm font-semibold"}>{title}{!item.read && <span className="sr-only">, unread</span>}</span>
            <time className="block text-xs text-muted-foreground" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("en-IN")}</time>
          </Link>;
        })}
      </div>
      <Link className="text-sm underline" href={existingLink}>Order and payment notifications</Link>
    </PopoverContent>
  </Popover>;
}

function Count({ value }: { value: number }) {
  return <span className="absolute -right-1 -top-1 rounded-full bg-red-700 px-1 text-xs text-white"
    data-testid="badge-notification-count">{value > 99 ? "99+" : value}</span>;
}
