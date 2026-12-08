import { randomInt } from "node:crypto";
import { api } from "../../tests/payoutHttpFixture";
import { db } from "@shared/db";
import { orders } from "@shared/schema";

test("customer declaration stays pending and repeated operator evidence yields one visible review", async () => {
  const [order] = await db.insert(orders).values({customerName:"Fixture",phone:"0000000000",address:"Fixture",
    items:[],subtotal:5,deliveryFee:0,total:5,status:"cancelled",billingSnapshot:{bill:{payablePaise:500}}}).returning();
  const statusPath = "/api/payments/verification-status/"+order.id;
  expect((await api.post("/api/orders/"+order.id+"/payment-confirmed")).data.outcome).toBe("pending");
  const path = "/api/admin/orders/"+order.id+"/settlement";
  const evidence = {transactionId:String(randomInt(100000000000,999999999999)),amountPaise:500,settledAt:new Date().toISOString()};
  await expect(api.post(path,evidence,{headers:{Authorization:""}})).rejects.toMatchObject({response:{status:401}});
  const recorded = await Promise.all([api.post(path,evidence),api.post(path,evidence)]);
  expect(recorded.map(result=>result.data.outcome)).toEqual(["review_required","review_required"]);
  const reply = (await api.get(statusPath)).data;
  expect(reply.message).toMatch(/do not pay again/i);
  expect(reply.verified).toBe(false);
  const queue = (await api.get("/api/admin/payment-reviews")).data.filter((row:{order_id:string})=>row.order_id===order.id);
  expect(queue).toHaveLength(1);
  expect(queue[0].verified_by).toBeTruthy();
});
