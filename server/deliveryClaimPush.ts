import { businessOn, managedChoices, onBusinessSetup } from "./businessSwitchState";
import type { Express } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { pool } from '@shared/db';
import { requireDeliveryAuth, type AuthenticatedDeliveryRequest } from './deliveryAuth';
import { sendExpoPush } from './mobilePush';
import { mobilePushFailure, validMobileToken } from './mobilePushRules';

const path = '/api/delivery/mobile-push';
const digest = (secret: string) => createHash('sha256').update(secret).digest('hex');
const receiptAttempts = 8;
const tokenHashSql = "encode(sha256(convert_to(d.token, 'UTF8')), 'hex')";
const terminalTicketErrors = new Set(['DeviceNotRegistered', 'MessageTooBig', 'InvalidCredentials', 'MismatchSenderId']);
type Device = { token: string; revoke_hash: string };
type ExpoResult = { status?: string; id?: string; details?: { error?: string } };
type PendingReceipt = { ticket_id: string; attempts: number };

function providerError(result: ExpoResult | undefined) {
  return mobilePushFailure({ code: result?.details?.error });
}
function project() {
  const id = process.env.DELIVERY_EXPO_PROJECT_ID;
  if ((managedChoices() || process.env.DELIVERY_PUSH_ENABLED === 'true') && process.env.JWT_SECRET &&
      process.env.JWT_SECRET !== 'delivery-jwt-secret-change-in-production' &&
      id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) &&
      ![process.env.CHEF_EXPO_PROJECT_ID, process.env.CUSTOMER_EXPO_PROJECT_ID].some(other => other?.toLowerCase() === id.toLowerCase())) return id;
}

export function registerDeliveryClaimPush(app: Express) {
  app.post(path, requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    const id = project();
    if (!id) return res.status(503).json({message:'Delivery notifications are unavailable.'});
    const {token, projectId} = req.body ?? {};
    if (!validMobileToken(token) || projectId !== id) return res.status(400).json({message:'Invalid Delivery device.'});
    const identity = req.delivery as {deliveryId?:string; exp?:number};
    if (!identity?.deliveryId || !identity.exp || identity.exp <= Date.now()/1000) return res.sendStatus(401);
    const secret = randomBytes(32).toString('hex');
    try {
      const result = await pool.query(`INSERT INTO delivery_push_devices(token,rider_id,project_id,revoke_hash,active_until)
        SELECT $1,id,$3,$4,to_timestamp($5) FROM delivery_personnel WHERE id=$2 AND is_active
        ON CONFLICT(token) DO UPDATE SET rider_id=EXCLUDED.rider_id, project_id=EXCLUDED.project_id,
        revoke_hash=EXCLUDED.revoke_hash, active_until=EXCLUDED.active_until`,
        [token,identity.deliveryId,id,digest(secret),identity.exp]);
      if (!result.rowCount) return res.sendStatus(403);
      res.json({secret});
    } catch { res.status(503).json({message:'Registration temporarily unavailable.'}); }
  });
  app.post(path+'/revoke', async (req,res) => {
    const {token,secret} = req.body ?? {};
    if (!validMobileToken(token) || typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return res.sendStatus(400);
    try {
      await pool.query('DELETE FROM delivery_push_devices WHERE token=$1 AND revoke_hash=$2',[token,digest(secret)]);
      res.json({success:true});
    } catch { res.status(503).json({message:'Unable to unregister device.'}); }
  });
}

export function startDeliveryClaimPushWorkers() {
  if (!project() && !managedChoices()) {onBusinessSetup(startDeliveryClaimPushWorkers);return;}
  if (project()) {
    startWorker(flushDeliveryClaims, 3000, 'Dispatch');
    startWorker(pollDeliveryClaimReceipts, 30000, 'Receipt lookup');
  }
}

function startWorker(work: () => Promise<void>, interval: number, label: string) {
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await work(); } catch { console.warn(`[delivery-push] ${label} temporarily unavailable`); }
    finally { busy = false; }
  }, interval).unref();
}

// A recorded ticket or terminal error ends sending for this offer/device. Receipt
// polling never sends a second notification, even if the offer has since expired.
async function recordTicket(projectId: string, orderId: string, offerId: string, device: Device, ticket?: ExpoResult) {
  const accepted = ticket?.status === 'ok';
  const ticketId = accepted && typeof ticket.id === 'string' && ticket.id.length <= 100 ? ticket.id || null : null;
  const error = accepted ? (ticketId ? null : 'TICKET_ID_MISSING') : providerError(ticket);
  if (!accepted && !terminalTicketErrors.has(error!)) return false;

  await pool.query(`WITH recorded AS (
    INSERT INTO delivery_claim_push_receipts(project_id,order_id,offer_id,token_hash,registration_hash,ticket_id,state,error_code)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (project_id,offer_id,token_hash) DO NOTHING
    RETURNING project_id, token_hash, registration_hash, error_code
  ) DELETE FROM delivery_push_devices d USING recorded r
    WHERE r.error_code='DeviceNotRegistered' AND d.project_id=r.project_id
      AND d.revoke_hash=r.registration_hash AND ${tokenHashSql}=r.token_hash`,
  [projectId, orderId, offerId, digest(device.token), device.revoke_hash, ticketId, ticketId ? 'pending' : 'failed', error]);
  return true;
}

export async function pollDeliveryClaimReceipts(send: typeof sendExpoPush = sendExpoPush) {
  const projectId = project();
  if (!projectId) return;
  await pool.query(`DELETE FROM delivery_claim_push_receipts WHERE project_id=$1 AND state<>'pending'
    AND created_at < now()-interval '1 day'`, [projectId]);
  // Reconcile a worker that stopped after taking its final lease.
  await pool.query(`UPDATE delivery_claim_push_receipts SET state='failed', error_code='RECEIPT_TIMEOUT'
    WHERE project_id=$1 AND state='pending' AND attempts >= $2 AND retry_at<=now()`, [projectId, receiptAttempts]);
  const { rows } = await pool.query<PendingReceipt>(`WITH due AS (
    SELECT ticket_id FROM delivery_claim_push_receipts WHERE project_id=$1 AND state='pending'
      AND retry_at<=now() AND attempts<$2 ORDER BY retry_at LIMIT 100 FOR UPDATE SKIP LOCKED
  ) UPDATE delivery_claim_push_receipts r SET attempts=r.attempts+1,retry_at=now()+interval '15 minutes'
    FROM due WHERE r.project_id=$1 AND r.ticket_id=due.ticket_id RETURNING r.ticket_id,r.attempts`, [projectId, receiptAttempts]);
  if (!rows.length) return;
  let receipts: Record<string, ExpoResult | undefined>;
  try {
    const response = await send('getReceipts', { ids: rows.map(row => row.ticket_id) }, process.env.DELIVERY_EXPO_ACCESS_TOKEN);
    if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data)) throw new Error('Invalid receipt response');
    receipts = response.data;
  } catch {
    await pool.query(`UPDATE delivery_claim_push_receipts SET error_code='PROVIDER_UNAVAILABLE'
      WHERE project_id=$1 AND state='pending' AND ticket_id=ANY($2::text[])`, [projectId, rows.map(row => row.ticket_id)]);
    return;
  }
  for (const row of rows) {
    const receipt = Object.hasOwn(receipts, row.ticket_id) ? receipts[row.ticket_id] : undefined;
    const delivered = receipt?.status === 'ok';
    const rejected = receipt?.status === 'error';
    if (!delivered && !rejected && row.attempts < receiptAttempts) continue;
    const error = delivered ? null : rejected ? providerError(receipt) : 'RECEIPT_TIMEOUT';
    await pool.query(`WITH completed AS (
      UPDATE delivery_claim_push_receipts SET state=$3,error_code=$4 WHERE project_id=$1 AND ticket_id=$2
        AND state='pending' AND attempts=$5 RETURNING project_id, token_hash, registration_hash, error_code
    ) DELETE FROM delivery_push_devices d USING completed r WHERE r.error_code='DeviceNotRegistered'
      AND d.project_id=r.project_id AND d.revoke_hash=r.registration_hash AND ${tokenHashSql}=r.token_hash`,
    [projectId, row.ticket_id, delivered ? 'provider_accepted' : 'failed', error, row.attempts]);
  }
}

export async function queueDeliveryClaim(order: {id:string; status:string; assignedTo?:string|null}) {
  const id = project();
  if (!businessOn("push") || !id || order.status !== 'accepted_by_chef' || order.assignedTo) return;
  await pool.query(`INSERT INTO delivery_claim_push_jobs(order_id,token,rider_id,expires_at)
    SELECT o.id,d.token,d.rider_id,now()+interval '5 minutes' FROM orders o
    CROSS JOIN delivery_push_devices d JOIN delivery_personnel r ON r.id=d.rider_id
    WHERE o.id=$1 AND o.assigned_to IS NULL AND o.status IN ('accepted_by_chef','prepared')
    AND o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb
    AND d.project_id=$2 AND d.active_until>now() AND r.is_active AND r.status='available'
    AND NOT EXISTS (SELECT 1 FROM orders active WHERE active.assigned_to=r.id
      AND active.status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery'))
    ON CONFLICT DO NOTHING`,[order.id,id]);
}

export async function flushDeliveryClaims() {
  if(!businessOn("push")) return;
  const id = project();
  if (!id) return;
  await pool.query('DELETE FROM delivery_claim_push_jobs WHERE expires_at<=now()');
  const {rows} = await pool.query(`WITH next AS (
    SELECT j.order_id,j.token,d.revoke_hash FROM delivery_claim_push_jobs j JOIN orders o ON o.id=j.order_id
    JOIN delivery_push_devices d ON d.token=j.token AND d.rider_id=j.rider_id
    JOIN delivery_personnel r ON r.id=d.rider_id
    WHERE j.retry_at<=now() AND j.expires_at>now() AND j.attempts<4 AND d.active_until>now()
    AND d.project_id=$1 AND r.is_active AND r.status='available'
    AND o.assigned_to IS NULL AND o.status IN ('accepted_by_chef','prepared')
    AND o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb
    AND NOT EXISTS (SELECT 1 FROM delivery_claim_push_receipts receipt WHERE receipt.project_id=$1
      AND receipt.offer_id='delivery-legacy:'||j.order_id AND receipt.token_hash=${tokenHashSql})
    AND NOT EXISTS (SELECT 1 FROM orders active WHERE active.assigned_to=r.id
      AND active.status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery'))
    ORDER BY j.retry_at LIMIT 100 FOR UPDATE OF j SKIP LOCKED)
    UPDATE delivery_claim_push_jobs j SET attempts=j.attempts+1,retry_at=now()+interval '30 seconds'
    FROM next WHERE j.order_id=next.order_id AND j.token=next.token RETURNING j.order_id,j.token,j.expires_at,next.revoke_hash`,[id]);
  if (!rows.length) return;
  const active = rows.filter(row => new Date(row.expires_at).getTime() > Date.now());
  if (!active.length) return;
  const response = await sendExpoPush('send',active.map(row => ({
    to:row.token, title:'New delivery available', body:'A kitchen accepted an order. Tap to view available deliveries.',
    ...deliveryAlarmPayload(row.order_id, `delivery-legacy:${row.order_id}`, new Date(row.expires_at).toISOString()),
  })),process.env.DELIVERY_EXPO_ACCESS_TOKEN);
  for (const [i,item] of active.entries()) {
    if (await recordTicket(id, item.order_id, `delivery-legacy:${item.order_id}`, item, response.data?.[i])) {
      await pool.query('UPDATE delivery_claim_push_jobs SET attempts=4 WHERE order_id=$1 AND token=$2',[item.order_id,item.token]);
    }
  }
}

/** Phase 4's persisted offer outbox drives the native channel for the same offer. */
export async function sendManagedDeliveryClaim(
  orderId: string, offer: { id: string; deadline: string; revision: number }, riderIds: string[],
  send: typeof sendExpoPush = sendExpoPush,
) {
  const projectId = project();
  if (!businessOn("push") || !projectId || !riderIds.length) return;
  const { rows } = await pool.query(`
    SELECT d.token, d.revoke_hash FROM hybrid_delivery_executions e
    JOIN orders o ON o.id = e.order_id
    JOIN delivery_personnel r ON r.id = ANY($4::varchar[])
    JOIN delivery_push_devices d ON d.rider_id = r.id
    WHERE o.id=$1 AND o.assigned_to IS NULL AND o.status IN ('accepted_by_chef','prepared')
      AND e.state->>'route' = 'platform_offer' AND e.state->>'offerDeadline' = $2 AND e.deadline_at > clock_timestamp()
      AND d.project_id=$3 AND d.active_until>clock_timestamp() AND r.is_active AND r.status='available'
      AND r.hybrid_service_pincodes @> ARRAY[e.snapshot->>'pincode']::text[]
      AND NOT EXISTS (SELECT 1 FROM delivery_claim_push_receipts receipt WHERE receipt.project_id=$3
        AND receipt.offer_id=$5 AND receipt.token_hash=${tokenHashSql})
      AND NOT EXISTS (SELECT 1 FROM orders active WHERE active.assigned_to = r.id
        AND active.status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery'))
    ORDER BY d.token`, [orderId, offer.deadline, projectId, riderIds, offer.id]);
  for (let offset = 0; offset < rows.length; offset += 100) {
    const ttl = Math.min(60, Math.floor((Date.parse(offer.deadline) - Date.now()) / 1000));
    if (ttl <= 0) return;
    const batch = rows.slice(offset, offset + 100);
    const response = await send('send', batch.map(({ token }) => ({
      to: token, title: 'New delivery available', body: 'Open RotiHai Delivery to check this offer.',
      ...deliveryAlarmPayload(orderId, offer.id, offer.deadline, offer.revision),
    })), process.env.DELIVERY_EXPO_ACCESS_TOKEN);
    let retry = false;
    for (const [index, device] of batch.entries()) {
      if (!await recordTicket(projectId, orderId, offer.id, device, response.data?.[index])) retry = true;
    }
    if (retry) throw new Error('Delivery Expo offer publication will be retried by the outbox.');
  }
}

function deliveryAlarmPayload(orderId: string, offerId: string, expiresAt: string, revision?: number) {
  const custom = process.env.DELIVERY_ORDER_ALARM_V1 === 'true';
  return {
    data: {type:'delivery_claim', orderId, offerId, expiresAt, ...(revision === undefined ? {} : {revision})},
    sound: custom ? 'rotihai_rider_offer.wav' : 'default',
    channelId: custom ? 'delivery-offers-v1' : 'delivery-claims',
    collapseId: digest(offerId), tag: offerId, priority: 'high',
    ttl: Math.max(0, Math.min(60, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000))),
  };
}
