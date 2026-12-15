import { businessOn } from "./businessSwitchState";
import { hostedRestricted } from "./hostedQaPolicy";
import type { Express } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '@shared/db';
import { pushSubscriptions } from '@shared/schema';
import { requireUser, type AuthenticatedUserRequest } from './userAuth';

export const isExpoPushToken = (value: unknown): value is string => typeof value === 'string' && /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/.test(value) && value.length < 256;
export function registerCustomerMobilePush(app: Express) {
  app.post('/api/user/mobile-push', requireUser(), async (req: AuthenticatedUserRequest, res) => {
    const token = req.body?.token;
    if (!isExpoPushToken(token)) return res.status(400).json({ message: 'Invalid device token' });
    try {
      await db.transaction(async tx => {
        // Move a device token between accounts without retaining the prior recipient.
        await tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, token), eq(pushSubscriptions.deviceType, 'expo')));
        await tx.insert(pushSubscriptions).values({ userId: req.authenticatedUser!.userId, userType: 'customer', deviceType: 'expo', endpoint: token, subscription: { token }, isActive: true });
      });
      res.json({ success: true });
    } catch { res.status(500).json({ message: 'Unable to register notifications' }); }
  });
  app.delete('/api/user/mobile-push', requireUser(), async (req: AuthenticatedUserRequest, res) => {
    if (!isExpoPushToken(req.body?.token)) return res.status(400).json({ message: 'Invalid device token' });
    try {
      await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, req.authenticatedUser!.userId), eq(pushSubscriptions.deviceType, 'expo'), eq(pushSubscriptions.endpoint, req.body.token)));
      res.json({ success: true });
    } catch { res.status(500).json({ message: 'Unable to disable notifications' }); }
  });
}
export async function sendCustomerMobilePush(userId: string, message: { title: string; body: string; data?: Record<string, unknown> }) {
  if (!businessOn("push") || hostedRestricted()) return;
  try {
    const subscriptions = await db.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.userId,userId),eq(pushSubscriptions.userType,'customer'),eq(pushSubscriptions.deviceType,'expo'),eq(pushSubscriptions.isActive,true)));
    for (const subscription of subscriptions) {
      if (!isExpoPushToken(subscription.endpoint)) continue;
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method:'POST', signal: AbortSignal.timeout(10000),
        headers:{ 'Content-Type':'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization:'Bearer '+process.env.EXPO_ACCESS_TOKEN } : {}) },
        body:JSON.stringify({ to:subscription.endpoint, title:message.title, body:message.body, data:message.data||{}, sound:'default', channelId:'orders' }),
      });
      if (!response.ok) continue;
      const result = await response.json() as { data?: { status?: string; details?: { error?: string } } };
      if (result.data?.details?.error === 'DeviceNotRegistered') await db.update(pushSubscriptions).set({isActive:false}).where(eq(pushSubscriptions.id,subscription.id));
    }
  } catch { console.warn('[MOBILE-PUSH] Unable to submit customer push notification'); }
}
