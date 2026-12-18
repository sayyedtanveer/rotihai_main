import { businessOn, managedChoices, onBusinessSetup } from "./businessSwitchState";
import type {Express,Request,Response,NextFunction} from 'express';
import { randomUUID } from 'node:crypto';
import { pool } from '@shared/db';
import { requireAdminOrManager } from './adminAuth';
import { requirePartner, type AuthenticatedPartnerRequest } from './partnerAuth';
import { validMobileToken, mobilePushFailure, mobilePushRetry } from './mobilePushRules';
import { sendExpoPush } from './mobilePush';
import { chefPushMessage, decryptToken, encryptToken, fingerprint, isUuid, matchesCapability, revocationSecret } from './chefPushRules';

type Config = { projectId: string; key: Buffer };
function config(): Config | undefined {
  if (!managedChoices() && process.env.CHEF_PUSH_ENABLED !== 'true') return;
  const projectId = process.env.CHEF_EXPO_PROJECT_ID;
  const key = process.env.CHEF_PUSH_KEY_HEX;
  if (!process.env.JWT_SECRET || !isUuid(projectId) || !key || !/^[a-f0-9]{64}$/i.test(key) ||
    projectId.toLowerCase() === process.env.CUSTOMER_EXPO_PROJECT_ID?.toLowerCase()) return;
  return {projectId:projectId.toLowerCase(), key:Buffer.from(key,'hex')};
}
const path = '/api/partner/mobile/push/devices';
const attempts = new Map<string,{count:number; until:number}>();
function rateLimit(req:Request,res:Response,next:NextFunction) {
  const now = Date.now();
  const peer = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  for (const [id, item] of attempts) if (item.until <= now) attempts.delete(id);
  const item = attempts.get(peer) ?? {count:0,until:now+60000};
  if (++item.count > 60 || (!attempts.has(peer) && attempts.size >= 10000)) return res.status(429).json({message:'Try again shortly.'});
  attempts.set(peer,item);
  next();
}

export function registerChefPushRoutes(app:Express) {
  app.post(path,requirePartner(),rateLimit,async (req:AuthenticatedPartnerRequest,res) => {
    const cfg = config();
    if (!cfg) return res.status(503).json({message:'Chef notifications are not configured.'});
    const { token, platform, projectId, applicationId } = req.body ?? {};
    if (!validMobileToken(token) || !['android','ios'].includes(platform) ||
      projectId !== cfg.projectId || (applicationId !== undefined && applicationId !== 'com.rotihai.partner')) {
      return res.status(400).json({message:'Invalid Chef device registration.'});
    }
    const { partnerId, chefId, exp } = req.partner! as NonNullable<AuthenticatedPartnerRequest['partner']> & {exp?:number};
    if (!partnerId || !chefId || !exp || exp <= Date.now()/1000) return res.sendStatus(401);
    const tokenHash = fingerprint(token);
    const client = await pool.connect().catch(() => undefined);
    if (!client) return res.sendStatus(503);
    try {
      await client.query('BEGIN');
      const owner = await client.query('SELECT id FROM partner_users WHERE id=$1 AND chef_id=$2 FOR SHARE',[partnerId,chefId]);
      if (!owner.rowCount) {
        await client.query('ROLLBACK');
        return res.sendStatus(403);
      }
      // Serialize token ownership changes even before the first device row exists.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('chef-device:' || $1,0))",[cfg.projectId+tokenHash]);
      const {rows:[active]} = await client.query(
        'SELECT id,partner_id,chef_id,platform,active_until FROM chef_push_devices WHERE project_id=$1 AND token_fingerprint=$2 AND revoked_at IS NULL FOR UPDATE',
        [cfg.projectId,tokenHash],
      );
      const expires = new Date(Math.min(exp*1000,Date.now()+30*86400000));
      const reuse = active && active.partner_id === partnerId && active.chef_id === chefId &&
        active.platform === platform && new Date(active.active_until)>new Date();
      const id = reuse ? active.id : randomUUID();
      const secret = revocationSecret(cfg.key,id);
      if (reuse) {
        await client.query('UPDATE chef_push_devices SET last_seen_at=now(),active_until=$2 WHERE id=$1',[id,expires]);
      } else {
        if (active) await client.query('UPDATE chef_push_devices SET revoked_at=now() WHERE id=$1',[active.id]);
        await client.query(`INSERT INTO chef_push_devices(id,partner_id,chef_id,project_id,platform,token_ciphertext,token_fingerprint,revocation_hash,active_until)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [id,partnerId,chefId,cfg.projectId,platform,encryptToken(cfg.key,id,token),tokenHash,fingerprint(secret),expires]);
      }
      // Permit rolling deployment before the optional device capability migration.
      const column = await client.query("SELECT 1 FROM pg_attribute WHERE attrelid='chef_push_devices'::regclass AND attname='alarm_channel_version' AND NOT attisdropped");
      const version = column.rowCount && platform === 'android' && req.body.alarmChannelVersion === 2 ? 2 : 1;
      if (column.rowCount) {
        await client.query('UPDATE chef_push_devices SET alarm_channel_version=$2 WHERE id=$1',[id,version]);
      }
      await client.query('COMMIT');
      res.json({registrationId:id,revocationSecret:secret,alarmChannelVersion:version});
    } catch {
      await client.query('ROLLBACK').catch(() => {});
      res.status(503).json({message:'Chef registration is temporarily unavailable.'});
    } finally { client.release(); }
  });
  app.post(path+'/revoke',rateLimit,async (req,res) => {
    const { registrationId, revocationSecret:secret } = req.body ?? {};
    if (!isUuid(registrationId) || typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return res.sendStatus(400);
    try {
      const {rows:[binding]} = await pool.query('SELECT revocation_hash FROM chef_push_devices WHERE id=$1',[registrationId]);
      const authorized = matchesCapability(binding?.revocation_hash ?? '0'.repeat(64),secret);
      if (!binding || !authorized) return res.sendStatus(403);
      await pool.query('UPDATE chef_push_devices SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[registrationId]);
      res.status(204).end();
    } catch {res.sendStatus(503);}
  });
  app.delete(path+'/:registrationId',requirePartner(),rateLimit,async (req:AuthenticatedPartnerRequest,res) => {
    if (!isUuid(req.params.registrationId)) return res.sendStatus(400);
    try {
      await pool.query(`UPDATE chef_push_devices d SET revoked_at=now() FROM partner_users p
        WHERE d.id=$1 AND d.partner_id=$2 AND d.chef_id=$3 AND p.id=d.partner_id AND p.chef_id=d.chef_id AND d.revoked_at IS NULL`,
        [req.params.registrationId,req.partner!.partnerId,req.partner!.chefId]);
      res.status(204).end();
    } catch {res.sendStatus(503);}
  });
  app.get(path,requirePartner(),rateLimit,async (req:AuthenticatedPartnerRequest,res) => {
    try {
      const {rows} = await pool.query(`SELECT d.id AS "registrationId", d.platform, d.last_seen_at AS "lastSeenAt"
        FROM chef_push_devices d JOIN partner_users p ON p.id=d.partner_id AND p.chef_id=d.chef_id
        WHERE d.partner_id=$1 AND d.chef_id=$2 AND d.revoked_at IS NULL AND d.active_until>now()
        ORDER BY d.last_seen_at DESC LIMIT 50`,[req.partner!.partnerId,req.partner!.chefId]);
      res.json({devices:rows});
    } catch {res.sendStatus(503);}
  });
  app.delete('/api/admin/chef-mobile/push/devices/:registrationId',requireAdminOrManager(),rateLimit,async (req,res) => {
    if (!isUuid(req.params.registrationId)) return res.sendStatus(400);
    try {
      await pool.query('UPDATE chef_push_devices SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[req.params.registrationId]);
      res.status(204).end();
    } catch {res.sendStatus(503);}
  });
}

export function startChefPushWorker() {
  if (process.env.CHEF_PUSH_ENABLED==='true' && !config()) console.error('[chef-push] Invalid Chef project/key configuration; dispatch disabled.');
  if (!config() && !managedChoices()) {onBusinessSetup(startChefPushWorker);return;}
  if (config()) setInterval(() => void runChefPush(),15000).unref();
}

type Provider = typeof sendExpoPush;
export async function deliverChefPush(cfg:Config, send:Provider=sendExpoPush) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows:[row]} = await client.query(`SELECT q.*,e.kind,e.source_id,e.revision,e.chef_id,e.created_at,
      to_jsonb(e)->>'driver_id' AS driver_id,to_jsonb(e)->>'driver_accepted_at' AS driver_accepted_at
      FROM chef_push_deliveries q JOIN chef_push_events e ON e.id=q.event_id
      WHERE q.state IN ('queued','receipt') ${businessOn('push')?'':"AND q.state='receipt'"} AND q.next_attempt<=now()
      ORDER BY q.next_attempt,q.event_id,q.device_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED`);
    if (!row) {await client.query('COMMIT');return false;}
    const finish = (state:string,error:string|null=null,ticket:string|null=null,delay=0,increment=0) => client.query(`
      UPDATE chef_push_deliveries SET state=$3,last_error=$4,ticket=COALESCE($5,ticket),
      next_attempt=now()+$6*interval '1 second',attempts=attempts+$7 WHERE event_id=$1 AND device_id=$2`,
      [row.event_id,row.device_id,state,error,ticket,delay,increment]);
    try {
      if (row.state === 'receipt') {
        const receipt = (await send('getReceipts',{ids:[row.ticket]},process.env.CHEF_EXPO_ACCESS_TOKEN)).data?.[row.ticket];
        if (!receipt) {
          if (Date.now()-new Date(row.created_at).getTime()>86400000) await finish('failed','RECEIPT_TIMEOUT');
          else await finish('receipt',null,null,120);
        } else if (receipt.status==='ok') await finish('sent');
        else throw Object.assign(new Error('Receipt rejected'),{code:receipt.details?.error});
      } else {
        const {rows:[device]} = await client.query(`SELECT d.token_ciphertext, to_jsonb(d)->>'alarm_channel_version' AS channel_version FROM chef_push_devices d JOIN partner_users p
          ON p.id=d.partner_id AND p.chef_id=d.chef_id WHERE d.id=$1 AND d.chef_id=$2 AND d.project_id=$3
          AND d.revoked_at IS NULL AND d.active_until>now() FOR SHARE OF p FOR UPDATE OF d`,
          [row.device_id,row.chef_id,cfg.projectId]);
        let relevant = false;
        let incomingNow = false;
        let driverName: string | undefined;
        if (device && Date.now()-new Date(row.created_at).getTime()<900000) {
          if (row.kind === 'subscription_assigned') {
            await client.query(`SELECT s.id FROM subscriptions s
              WHERE s.id=(SELECT l.subscription_id FROM subscription_delivery_logs l WHERE l.id=$1) FOR SHARE`,[row.source_id]);
            const result = await client.query(`SELECT l.id FROM subscription_delivery_logs l JOIN subscriptions s ON s.id=l.subscription_id
              WHERE l.id=$1 AND l.chef_push_revision=$2 AND coalesce(l.chef_override_id,s.chef_id)=$3
              AND l.status='scheduled' AND l.skip_reason IS NULL AND s.status='active' AND s.is_paid
              AND l.date::date=s.next_delivery_date::date AND s.remaining_deliveries>0 FOR SHARE OF l`,[row.source_id,row.revision,row.chef_id]);
            relevant = Boolean(result.rowCount);
          } else if (row.kind === 'driver_accepted') {
            // Match the actual acceptance, independently of later kitchen-ready revisions.
            // Event identity fields are read as JSON above so existing queues work before the manual SQL update.
            const result = await client.query(`SELECT delivery_person_name AS "driverName" FROM orders
              WHERE id=$1 AND chef_id=$2 AND assigned_to=$3 AND delivery_accepted_at=$4::timestamptz
              AND payment_status='confirmed'
              AND status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery')
              FOR SHARE`,[row.source_id,row.chef_id,row.driver_id,row.driver_accepted_at]);
            relevant = Boolean(result.rowCount);
            driverName = result.rows[0]?.driverName;
          } else {
            const result = await client.query(`SELECT id, delivery_time, delivery_date,
              CASE WHEN delivery_time IS NOT NULL THEN (SELECT prepare_window_hours FROM roti_settings
                WHERE is_active ORDER BY created_at DESC LIMIT 1) END AS prepare_window_hours
              FROM orders WHERE id=$1 AND chef_push_revision=$2 AND
              CASE WHEN $4='refresh' THEN chef_id IS DISTINCT FROM $3 ELSE chef_id=$3 AND
              CASE WHEN $4='cancelled' THEN status='cancelled' ELSE status='confirmed' AND payment_status='confirmed' END END
              FOR SHARE`,[row.source_id,row.revision,row.chef_id,row.kind]);
            relevant = Boolean(result.rowCount);
            const order = result.rows[0];
            if (order) {
              const delivery = Date.parse(String(order.delivery_date ?? '').slice(0, 10) + 'T' +
                String(order.delivery_time ?? '').slice(0, 5) + ':00+05:30');
              incomingNow = !order.delivery_time || Date.now() >= delivery - (order.prepare_window_hours ?? 2) * 3_600_000;
            }
          }
        }
        if (!relevant) await finish('superseded','STALE_OR_INACTIVE');
        else {
          const token = decryptToken(cfg.key,row.device_id,device.token_ciphertext);
          const alarmSeconds = incomingNow
            ? Math.max(0, Math.min(60, Math.floor((new Date(row.created_at).getTime() + 60_000 - Date.now()) / 1000))) : 0;
          const ticket = (await send('send',{to:token,...chefPushMessage({...row,driverName},alarmSeconds,
            process.env.CHEF_ORDER_ALARM_V1 === 'true',device.channel_version === '2')},process.env.CHEF_EXPO_ACCESS_TOKEN)).data;
          if (ticket?.status!=='ok' || !ticket.id) throw Object.assign(new Error('Ticket rejected'),{code:ticket?.details?.error});
          await finish('receipt',null,ticket.id,900);
        }
      }
    } catch(error) {
      const code = mobilePushFailure(error);
      if (code==='DeviceNotRegistered') {
        await client.query('UPDATE chef_push_devices SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[row.device_id]);
      }
      if (['InvalidCredentials','MismatchSenderId'].includes(code)) console.error('[chef-push] Expo credential configuration failed:',code);
      const terminal = ['DeviceNotRegistered','MessageTooBig','InvalidCredentials','MismatchSenderId'].includes(code) || row.attempts>=4;
      await finish(terminal?'failed':row.state,code,null,mobilePushRetry(row.attempts)+Math.floor(Math.random()*15),1);
    }
    await client.query('COMMIT');
    return true;
  } catch(error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {client.release();}
}

let running = false;
async function runChefPush() {
  const cfg = config();
  if (!cfg || running) return;
  running = true;
  try {
    // Bound the send window and exclude devices registered after the event.
    if(businessOn("push")) await pool.query(`INSERT INTO chef_push_deliveries(event_id,device_id)
      SELECT e.id,d.id FROM chef_push_events e JOIN chef_push_devices d
      ON d.chef_id=e.chef_id AND d.project_id=$1 AND d.created_at<=e.created_at
      WHERE e.created_at>now()-interval '15 minutes' AND d.active_until>now() AND d.revoked_at IS NULL
      ON CONFLICT DO NOTHING`,[cfg.projectId]);
    for (let n=0;n<20;n++) if (!await deliverChefPush(cfg)) break;
  } catch {console.warn('[chef-push] Worker unavailable; check migrations and queue health.');}
  finally {running=false;}
}
