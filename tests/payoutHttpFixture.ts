import gpayRoutes, {paymentStatus} from "../server/routes/gpay-verification";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import express from "express";
import axios from "axios";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { db, pool } from "@shared/db";
import { adminUsers } from "@shared/schema";
import { registerAdminRoutes } from "../server/adminRoutes";
import { generateAccessToken } from "../server/adminAuth";

export const api = axios.create({proxy:false});
let server: Server | undefined;
beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL || "");
  if (url.hostname !== "127.0.0.1" || url.port !== "55491" || url.pathname !== "/rotihai_offer_test" || url.username !== "rotihai_offer_test")
    throw new Error("Disposable payout database required");
  process.env.JWT_SECRET = randomUUID();
  const id = randomUUID();
  const [admin] = await db.insert(adminUsers).values({username:id,email:id+"@example.test",passwordHash:"fixture",role:"super_admin"}).returning();
  const app = express();
  app.use(express.json());
  registerAdminRoutes(app);
  app.use("/api/payments",gpayRoutes);
  app.post("/api/orders/:id/payment-confirmed",paymentStatus);
  server = app.listen(0,"127.0.0.1");
  await once(server,"listening");
  api.defaults.baseURL = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  api.defaults.headers.common.Authorization = "Bearer " + generateAccessToken(admin);
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve,reject)=>server!.close(error=>error?reject(error):resolve()));
  await pool.end();
});
