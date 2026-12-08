import assert from "node:assert/strict";
import path from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { registerRoutes } from "../server/routes";
import { registerPartnerAccountRoutes } from "../server/partnerAccountRoutes";

const target = new URL(process.env.DATABASE_URL!);
assert.ok(["test","production"].includes(process.env.NODE_ENV ?? "") ||
  (process.env.NODE_ENV === "development" && process.env.ROTIHAI_LOCAL_QA_MODE === "acceptance"));
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.username, "rotihai_ops_fixture");
assert.match(target.pathname, /^\/rotihai_ops_(combined|missing|admin_setup)$/);

async function main() {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader("X-RotiHai-Environment", "test-harness");
    next();
  });
  const imagePort = Number(process.env.ROTIHAI_OPS_TEST_IMAGE_PORT);
  if (imagePort) {
    assert.equal(process.env.NODE_ENV, "test");
    const images = new Map<string, Buffer>();
    const imageFixture = express();
    imageFixture.post("/v1_1/fixture/:resource/upload", multer({
      storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 },
    }).single("file"), (req, res) => {
      if (!req.file) return res.sendStatus(400);
      const id = randomUUID();
      images.set(id, req.file.buffer);
      return res.json({ public_id: id, secure_url: "http://127.0.0.1:" + imagePort + "/image/" + id });
    });
    imageFixture.get("/image/:id", (req, res) => {
      const image = images.get(req.params.id);
      return image ? res.type("image/jpeg").send(image) : res.sendStatus(404);
    });
    await new Promise<void>((resolve, reject) => imageFixture.listen(imagePort, "127.0.0.1", resolve).once("error", reject));
  }
  app.use(express.json({ limit: "3mb", verify(req, _res, buffer) {
    if (req.url === "/api/payments/gateway/webhook") (req as typeof req & { rawBody?: Buffer }).rawBody = buffer;
  } }));
  app.use(cookieParser());
  registerPartnerAccountRoutes(app);
  const server = await registerRoutes(app);
  app.use("/api", (_req, res) => { res.status(404).json({ message: "API route unavailable." }); });
  if (process.env.ROTIHAI_WEB_TEST_BUILD) {
    const root = path.resolve(process.env.ROTIHAI_WEB_TEST_BUILD);
    app.use(express.static(root));
    app.get("*", (_req, res) => res.sendFile(path.join(root, "index.html")));
  }
  const phonePilot = process.env.NODE_ENV === "test" && process.env.ROTIHAI_OPS_USB_PILOT === "true";
  const gstPhone = process.env.NODE_ENV === "test" && process.env.ROTIHAI_GST_FIXTURE_USB === "true";
  const gstPhonePort = Number(process.env.ROTIHAI_GST_DEVICE_PORT ?? 55173);
  if (gstPhone) assert.ok([55173,55174].includes(gstPhonePort), "Use a dedicated loopback GST fixture port.");
  server.listen(gstPhone ? gstPhonePort : phonePilot ? Number(process.env.ROTIHAI_OPS_USB_PILOT_PORT ?? 5173) : 0, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address === "object") process.send?.({ origin: "http://127.0.0.1:" + address.port });
  });
}

main().catch(error => { console.error(error); process.exitCode = 1; });
