import { hostedRestricted } from "../hostedQaPolicy";
import { pool } from '@shared/db';
import { broadcastSubscriptionDeliveryToAvailableDelivery } from '../websocket';

let running = false;

export async function deliverPreparationEvent(notify = broadcastSubscriptionDeliveryToAvailableDelivery) {
  if (hostedRestricted()) return false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows:[event]} = await client.query(`SELECT * FROM chef_preparation_outbox
      WHERE delivered_at IS NULL ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!event) { await client.query('COMMIT'); return false; }
    if (event.status === 'preparing') {
      const {rows:[delivery]} = await client.query(`SELECT l.*,s.customer_name,s.phone,s.address
        FROM subscription_delivery_logs l JOIN subscriptions s ON s.id=l.subscription_id
        WHERE l.id=$1 AND l.status IN ('preparing','prepared') AND l.skip_reason IS NULL
        AND s.status='active' AND s.is_paid AND coalesce(l.chef_override_id,s.chef_id)=$2
        AND l.date::date = (now() AT TIME ZONE 'UTC')::date AND l.date::date = s.next_delivery_date::date`,
        [event.occurrence_id,event.chef_id]);
      if (delivery) await notify({
        id:delivery.id, subscriptionId:delivery.subscription_id, date:delivery.date, time:delivery.time, status:delivery.status,
        deliveryPersonId:delivery.delivery_person_id,
        subscription:{customerName:delivery.customer_name,phone:delivery.phone,address:delivery.address},
      });
    }
    await client.query('UPDATE chef_preparation_outbox SET delivered_at=now() WHERE occurrence_id=$1 AND status=$2',
      [event.occurrence_id,event.status]);
    await client.query('COMMIT');
    return true;
  } catch(error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {client.release();}
}

export async function flushPreparationOutbox() {
  if (running) return;
  running = true;
  try {
    for (let n=0;n<20;n++) if (!await deliverPreparationEvent()) break;
  } catch { console.warn('[chef-preparation] Outbox unavailable; check migration and queue health.'); }
  finally { running = false; }
}
