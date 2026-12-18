import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
export function revocationSecret(key: Buffer, id: string) {
  return createHmac('sha256', key).update('chef-revoke:' + id).digest('hex');
}
export function matchesCapability(stored: string, secret: string) {
  const digest = Buffer.from(fingerprint(secret), 'hex');
  const expected = Buffer.from(stored, 'hex');
  return digest.length === expected.length && timingSafeEqual(digest, expected);
}
function encryptionKey(key: Buffer) {
  return createHmac('sha256', key).update('chef-token-storage-v1').digest();
}
export function encryptToken(key: Buffer, id: string, token: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(key), nonce);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([nonce, cipher.update(token), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
export function decryptToken(key: Buffer, id: string, value: string) {
  const data = Buffer.from(value, 'base64');
  const decoder = createDecipheriv('aes-256-gcm', encryptionKey(key), data.subarray(0,12));
  decoder.setAAD(Buffer.from(id));
  decoder.setAuthTag(data.subarray(-16));
  return Buffer.concat([decoder.update(data.subarray(12,-16)), decoder.final()]).toString();
}

export function chefPushMessage(event: {event_id:string; chef_id:string; source_id:string; kind:string; driverName?:string|null}, alarmSeconds = 0, customSound = true, channelV2 = false) {
  const data: {eventId:string; chefId:string; orderId?:string; kind?:string; expiresAt?:string} = {eventId:'chef:'+event.event_id, chefId:event.chef_id};
  if (['new','assigned','cancelled','driver_accepted'].includes(event.kind)) data.orderId = event.source_id;
  const urgent = alarmSeconds > 0 && (event.kind === 'new' || event.kind === 'assigned');
  if (urgent) {
    data.kind = 'incoming_order';
    data.expiresAt = new Date(Date.now() + alarmSeconds * 1000).toISOString();
  }
  const driverName = event.driverName?.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,60);
  return {
    title: event.kind === 'driver_accepted' ? 'Delivery partner accepted' : event.kind === 'new' ? 'New order available' : 'Kitchen orders updated',
    body: event.kind === 'driver_accepted'
      ? (driverName ? driverName+' accepted this delivery. Open the order for details.' : 'A delivery partner accepted this delivery. Open the order for details.')
      : 'Open RotiHai Partner to review your kitchen.',
    data, channelId:urgent && customSound ? (channelV2 ? 'kitchen-incoming-v2' : 'kitchen-incoming-v1') : 'kitchen',
    sound:urgent && customSound ? 'rotihai_kitchen_order.wav' : 'default',
    priority:'high' as const, ttl:urgent ? alarmSeconds : 900,
    ...(urgent ? { collapseId: data.eventId, tag: data.eventId } : {}),
  };
}
