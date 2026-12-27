import type { PoolClient } from "pg";

// Called inside the existing claim transaction. A blocked item keeps its retry budget.
export async function reserveDelivery(db: PoolClient, connection: string, sender: string, job: string, onDue?:(ms:number)=>void) {
  const {
    rows: [row],
  } = await db.query(
    `INSERT INTO wa_commerce_profiles(connection_id,dispatch_after,recipient_slots)
 VALUES($1,clock_timestamp()+interval '250 ms',jsonb_build_object($2::text,clock_timestamp()+interval '6 seconds'))
 ON CONFLICT(connection_id) DO UPDATE SET dispatch_after=clock_timestamp()+interval '250 ms',
 recipient_slots=coalesce((SELECT jsonb_object_agg(k,v)
 FROM jsonb_each_text(wa_commerce_profiles.recipient_slots) AS slot(k,v)
 WHERE v::timestamptz>clock_timestamp()),'{}'::jsonb)||excluded.recipient_slots
 WHERE wa_commerce_profiles.dispatch_after<=clock_timestamp()
 AND coalesce((wa_commerce_profiles.recipient_slots->>$2)::timestamptz,'-infinity')<=clock_timestamp()
 RETURNING connection_id`,
    [connection, sender],
  );
  if (row) return true;
  const deferred=await db.query(
    `UPDATE wa_outbox SET next_attempt_at=greatest(clock_timestamp()+interval '250 ms',
 p.dispatch_after,(p.recipient_slots->>$2)::timestamptz)
 FROM wa_commerce_profiles p WHERE wa_outbox.id=$3 AND wa_outbox.connection_id=$1
 AND p.connection_id=wa_outbox.connection_id AND wa_outbox.state='pending'
 RETURNING ceil(1000*extract(epoch from (wa_outbox.next_attempt_at-clock_timestamp())))::int AS wait_ms`,
    [connection, sender, job],
  );
  if(deferred.rows[0]?.wait_ms>0)onDue?.(deferred.rows[0].wait_ms);
  return false;
}
