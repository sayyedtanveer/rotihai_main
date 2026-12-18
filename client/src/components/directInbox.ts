export type InboxFilter = "unread" | "all" | "active" | "waiting" | "assigned" | "mine";
type Row = {
  id:string; name:string; released_order_id?:string|null;
  unread?:boolean; support_available?:boolean; state:string; journey_state:string; claimed:boolean; mine:boolean;
};

export function matchesInbox(row:Row, filter:InboxFilter, input:string) {
  const active = row.state === "OPEN";
  const support = active && row.support_available!==false && row.journey_state === "HUMAN_HANDOVER";
  const eligible = {
    all:true, active, unread:support && !!row.unread, waiting:support && !row.claimed,
    assigned:support && row.claimed, mine:support && row.claimed && row.mine
  };
  const term = input.trim().replace(/^#/, "").toLowerCase();
  return eligible[filter] && [row.name,row.id,row.released_order_id]
    .some(value=>value?.toLowerCase().includes(term));
}
