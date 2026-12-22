import { hostedFeatures } from "./hostedQaPolicy";
import { hostedQaMode, localQaMode } from "./env";
import { directFoundation } from "./direct";
import { randomUUID as requestUUID } from "node:crypto";
import { checkHostedQaDatabase } from "./hostedQaReadiness";
import express, { type Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import cookieParser from "cookie-parser";
import multer from "multer";
import path from "path";
import fs from "fs";
import { registerRoutes } from "./routes";
import { registerPartnerAccountRoutes } from "./partnerAccountRoutes";
import { installBusinessSwitches } from "./qaBusinessSwitches";
import { requireAdminOrManager, requireSuperAdmin } from "./adminAuth";
import { saveImageFile, getImagePath, imageExists, deleteImageFile } from "./imageService";

// ⚠️ CRITICAL: Use ENABLE_VITE flag instead of NODE_ENV
// This ensures Vite is only used when explicitly enabled locally
// ENABLE_VITE=true → local development with vite.config
// ENABLE_VITE=false or undefined → deployed environments (no vite.config)
const enableVite = process.env.ENABLE_VITE === "true";

// 🔒 DATABASE SAFETY CHECK: Prevent dev from using prod database (unless explicitly allowed)
if (enableVite) {
  const dbUrl = process.env.DATABASE_URL || "";
  const allowProdDb = process.env.ALLOW_PROD_DB_IN_DEV === "true";  // ✅ FIXED: Check for "true"

  if (dbUrl.includes("rotihai_prod") && !allowProdDb) {
    console.error("❌ ❌ ❌ CRITICAL ERROR ❌ ❌ ❌");
    console.error("DEV SERVER IS USING PRODUCTION DATABASE!");
    console.error("This will corrupt production data!");
    console.error("");
    console.error("✅ FIX #1: Update .env to use rotihai_dev database");
    console.error("   DATABASE_URL=postgresql://user:pass@host:5432/rotihai_dev");
    console.error("");
    console.error("✅ FIX #2: Or, to RUN LOCALLY WITH PRODUCTION DB (for debugging):");
    console.error("   Add to .env: ALLOW_PROD_DB_IN_DEV=true");
    console.error("   ⚠️ WARNING: This will use real production data locally!");
    console.error("");
    console.error("Available databases:");
    console.error("  📊 rotihai_prod - Production database (DO NOT USE IN DEV unless ALLOW_PROD_DB_IN_DEV=true)");
    console.error("  🧪 rotihai_dev  - Development database (USE THIS IN DEV)");
    console.error("  🧪 rotihai_test - Test database (USE FOR TESTS)");
    console.error("");
    process.exit(1); // Exit immediately - do not start server
  }

  if (allowProdDb && dbUrl.includes("rotihai_prod")) {
    console.warn("⚠️  ⚠️  ⚠️  WARNING ⚠️  ⚠️  ⚠️");
    console.warn("RUNNING LOCAL DEV SERVER WITH PRODUCTION DATABASE!");
    console.warn("Any changes made will affect real production data.");
    console.warn("DATABASE: " + dbUrl.split("/").pop());
    console.warn("");
  } else if (!dbUrl.includes("rotihai_prod")) {
    console.log("✅ Database safety check passed - using DEVELOPMENT database");
    console.log(`   DATABASE: ${dbUrl.split("/").pop()}`);
  }
}

// Simple logger function - avoid importing from vite which is dev-only
const log = (message: string, source = "express") => {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
};

const app = express();
console.log("🚀 Server is starting...");
debugger;
declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
const startDirect = directFoundation(app);
app.use('/api/business-operations/application/agreement', express.json({ limit: '3mb' }));
app.use('/api/business-operations/application/steps', express.json({ limit: '7mb' }));
app.use('/api/admin/business-operations/onboarding/:id/assisted/steps', express.json({ limit: '7mb' }));
app.use('/api/business-operations/application/menu', express.json({ limit: '3mb' }));
app.use(['/api/admin/business-finance/tax-rules','/api/admin/business-finance/invoices/commercial-adjustment'],express.json({limit:'3mb'}));
app.use(express.json({
  verify: (req: Request, _res: Response, buf: Buffer) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

if (localQaMode) {
  app.use("/api", (req, res, next) => {
    res.setHeader("X-RotiHai-Environment", "local-qa-" + localQaMode);
    if (localQaMode === "preflight" && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      return res.status(503).json({ message: "Local QA is in read-only preflight." });
    }
    next();
  });
}

// Set Cache-Control headers based on environment
app.use((req, res, next) => {
  if (enableVite) {
    // Development (Vite enabled): Never cache - always fresh
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
  }
  // Production (Vite disabled): Intelligent caching based on file type
  else if (req.path === '/version.json') {
    // ✅ Version JSON: MUST NOT CACHE - used for deployment detection
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
      'ETag': Date.now().toString(), // Unique ETag per second
    });
  }
  // ✅ Service Worker: MUST NOT CACHE - always fresh to enable instant updates
  else if (req.path === '/sw.js') {
    res.set({
      'Cache-Control': 'no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
  }
  // ✅ HTML Files: AGGRESSIVE No cache - never store, always validate
  // This ensures browsers fetch fresh HTML on every visit
  else if (req.path.endsWith('.html') || req.path === '/') {
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
      'Pragma': 'no-cache, no-store',
      'Expires': '-1',
      'ETag': Date.now().toString(), // Force revalidation every second
    });
  }
  // ✅ Hashed Static Assets: Cache aggressively (hash changes on every build)
  else if (req.path.match(/\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|eot)$/i)) {
    // These files have content hashes in production - safe to cache long-term
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
  }
  // ✅ JSON/Manifest: Cache briefly (may change)
  else if (req.path.match(/\.(json|xml|webmanifest)$/i)) {
    res.set({
      'Cache-Control': 'public, max-age=3600', // 1 hour
    });
  }
  // ✅ API Endpoints: Never cache
  else if (req.path.startsWith('/api/')) {
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
  }
  // ✅ Default for other files: Safe short cache
  else {
    res.set({
      'Cache-Control': 'public, max-age=3600',
    });
  }
  next();
});

// Multer configuration for image uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}`));
    }
  },
});

// CORS middleware
app.use((req, res, next) => {
  if (hostedQaMode && req.headers.origin &&
      !process.env.ROTIHAI_QA_FRONTEND_ORIGINS!.split(",").includes(req.headers.origin)) {
    return res.sendStatus(403);
  }
  if (hostedQaMode) res.vary("Origin");
  const origin = req.headers.origin || "*";
  if (!hostedQaMode || req.headers.origin) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Access-Control-Allow-Credentials", "true");
  }
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization, Idempotency-Key, X-RotiHai-Device, X-RotiHai-Payment-Proof, X-RotiHai-Application-Case");

  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

app.use((req, res, next) => {
  const start = Date.now();
  const isApi = req.path === "/api" || req.path.startsWith("/api/");
  const requestId = requestUUID();
  if (isApi) res.setHeader("X-Request-Id", requestId);

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (isApi) {
      const route = typeof req.route?.path === "string" ? req.route.path : "<unmatched>";
      log(`${req.method} ${route} ${res.statusCode} in ${duration}ms requestId=${requestId}`);
    }
  });

  next();
});

export const startup = (async () => {
  if (hostedQaMode) {
    const { pool } = await import("@shared/db");
    const failure = await checkHostedQaDatabase(pool);
    if (failure) {
      await pool.end();
      throw new Error(`Hosted QA: database readiness check failed (${failure})`);
    }
    await installBusinessSwitches(app,pool,requireSuperAdmin());
    if (process.env.RENDER_GIT_BRANCH === "qa") {
      const { workforceEmailBlocker, workforceEmailFlag } = await import("./emailService");
      const { workforceEmailAvailable } = await import("./workforceEmailSignIn");
      const registration = workforceEmailFlag(process.env.ROTIHAI_WORKFORCE_EMAIL_REGISTRATION_ENABLED);
      try {
        const reason = workforceEmailBlocker() ??
          (await workforceEmailAvailable("partner") ? "ready" : "partner-email-column-missing");
        console.info(`[QA Partner OTP] login=${reason} registrationSwitch=${registration}`);
      } catch {
        console.warn("[QA Partner OTP] schema-check-failed");
      }
    }
    (await import("./qaDownloads")).installQaDownloads(app);
    (await import("./qaTestRoutes")).installTestProfiles(app);
    app.get(["/api/health", "/api/ready"], async (_req, res) => {
      const ok = await checkHostedQaDatabase(pool) === null;
      res.setHeader("Cache-Control", "no-store");
      const revision = process.env.RENDER_GIT_COMMIT;
      if (process.env.RENDER_GIT_BRANCH === "qa" && revision && /^[a-f0-9]{40}$/.test(revision)) {
        res.setHeader("X-QA-Revision", revision);
      }
      res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "unavailable", mode: "qa-api" });
    });
    if (!hostedFeatures()) app.post("/api/upload", (_req, res) => res.status(503).json({ message: "External uploads are disabled in hosted QA." }));
  }
  await startDirect?.();
  registerPartnerAccountRoutes(app);

  // ===== IMAGE UPLOAD & SERVING =====

  // POST /api/upload - Upload image (Admin only)
  app.post("/api/upload", requireAdminOrManager(), upload.single("image"), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ message: "No file uploaded" });
        return;
      }

      // Save image file to Cloudinary
      const result = await saveImageFile(req.file, hostedQaMode ? "rotihai-qa" : "rotihai");
      if (!result.success) {
        res.status(400).json({ message: result.error });
        return;
      }

      res.json({
        success: true,
        url: result.url,
        filename: result.filename,
        fileSize: result.fileSize,
      });
    } catch (error: any) {
      console.error("Image upload error:", error);
      res.status(500).json({ message: "Failed to upload image" });
    }
  });

  // GET /uploads/:filename - Serve uploaded images (public)
  app.get("/uploads/:filename", (req: Request, res: Response) => {
    try {
      const { filename } = req.params;

      // Validate filename to prevent directory traversal
      if (!filename || filename.includes("..") || filename.includes("/")) {
        res.status(400).json({ message: "Invalid filename" });
        return;
      }

      // the imageExists and getImagePath functions are already imported at the top of the file
      if (!imageExists(filename)) {
        res.status(404).json({ message: "Image not found" });
        return;
      }

      const filepath = getImagePath(filename);

      // Set cache headers for images
      res.setHeader("Cache-Control", "public, max-age=86400"); // 24 hours

      res.sendFile(filepath);
    } catch (error: any) {
      console.error("Image serving error:", error);
      res.status(500).json({ message: "Failed to serve image" });
    }
  });

  // Health check endpoint — DB-aware (prevents Render spindown + catches DB failures)
  // External monitors (UptimeRobot etc.) should ping this every 5 minutes.
  app.get("/api/health", async (req: Request, res: Response) => {
    let dbStatus = "skipped";

    if (req.query.db_check === "true") {
      try {
        const { db } = await import("@shared/db");
        await db.execute(sql`SELECT 1`);
        dbStatus = "connected";
      } catch (err: any) {
        dbStatus = "unreachable";
      }
    }

    res.status(200).json({
      status: "ok",
      db: dbStatus,
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()) + "s",
    });
  });

  const server = await registerRoutes(app);

  // Global error handler - MUST set JSON content-type
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const candidate = err?.status || err?.statusCode;
    const status = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
    const message = status >= 500 ? "Internal Server Error" : "Request could not be processed";
    if (status >= 500) console.error("API request failed", { status, requestId: res.getHeader("X-Request-Id") });

    // Force JSON content-type
    res.setHeader('Content-Type', 'application/json');
    res.status(status).json({ message });
  });

  // 404 handler for API routes - ensures JSON response instead of HTML fallback
  // IMPORTANT: This must come AFTER all route registrations
  app.use('/api', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(404).json({ message: "API endpoint not found" });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (enableVite) {
    // ✅ VITE ENABLED (local dev): Setup Vite dev server with HMR
    try {
      const { setupVite } = await import("./vite.js");
      await setupVite(app, server);
      console.log("✅ Vite dev server initialized");
    } catch (error) {
      console.error("❌ Failed to setup Vite dev server:", error);
      throw error;
    }
  } else if (!hostedQaMode) {
    // Hosted QA serves the frontend separately from Vercel.
    // 🚀 VITE DISABLED (deployed envs): Serve pre-built static files
    try {
      const { serveStatic } = await import("./vite.js");
      serveStatic(app);
      console.log("✅ Static file server initialized");
    } catch (error) {
      console.error("❌ CRITICAL: Failed to serve static files:", error);
      throw error;
    }
  }

  if (!localQaMode && (!hostedQaMode || hostedFeatures())) {
    const { startApplicationWorkers } = await import("./backgroundWorkers");
    startApplicationWorkers();
    try {
      const { startCronJobs } = await import("./cronJobs");
      startCronJobs();
    } catch (error) {
      console.error("Failed to start cron jobs:", error);
    }
  }

  // ✅ Warm up push notification service at startup (not lazily on first request)
  if (!hostedQaMode || hostedFeatures()) try {
    const { isPushConfiguredAsync } = await import("./pushService");
    const pushReady = await isPushConfiguredAsync();
    if (pushReady) {
      log("Push notifications: READY ✅ (VAPID configured)");
    } else {
      log("Push notifications: DISABLED ⚠️ (VAPID keys missing — set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL)");
    }
  } catch (error) {
    console.error("Failed to initialize push service:", error);
  }



  // Initialize default Admin Settings for Pre-order Meal Periods (idempotent)
  if (!localQaMode && !hostedQaMode) try {
    const { adminSettings } = await import("@shared/schema");
    const { db } = await import("@shared/db");
    const defaultPreorderSettings = [
      { key: 'preorder_lunch_start_time', value: '11:00', description: 'Pre-order Lunch Start' },
      { key: 'preorder_lunch_end_time', value: '16:00', description: 'Pre-order Lunch End' },
      { key: 'preorder_dinner_start_time', value: '18:00', description: 'Pre-order Dinner Start' },
      { key: 'preorder_dinner_end_time', value: '22:00', description: 'Pre-order Dinner End' },
    ];
    for (const setting of defaultPreorderSettings) {
      await db.insert(adminSettings)
        .values(setting)
        .onConflictDoNothing({ target: adminSettings.key }); 
    }
    console.log("✅ Admin settings verified/initialized");
  } catch (err) {
    console.warn("⚠️ Failed to initialize admin settings:", err);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  // reusePort is Linux/macOS only — omit on Windows to avoid ENOTSUP
  const listenOptions: Record<string, unknown> = { port, host: localQaMode ? "127.0.0.1" : "0.0.0.0" };
  if (process.platform !== "win32") {
    listenOptions.reusePort = true;
  }
  server.listen(listenOptions, () => {
    log(`serving on port ${port}`);

    // ✅ Diagnostics: Show JWT configuration on startup
    console.log("\n🔐 ===== JWT CONFIGURATION =====");
    console.log("JWT_SECRET env var is:", process.env.JWT_SECRET ? "SET ✅" : "NOT SET (using fallback) ⚠️");
    console.log("All auth modules will use:", process.env.JWT_SECRET ? `process.env.JWT_SECRET` : `fallback 'mysecretkey123'`);
    console.log("================================\n");

    // ✅ LAYER 2: Self-ping keep-alive (defensive backup to UptimeRobot)
    // Only activates on Render (RENDER_EXTERNAL_URL is set by Render automatically).
    // Fires every 14 min — just under the 15-min Render spindown threshold.
    // Primary keep-alive is UptimeRobot (every 5 min) — this is the fallback.
    const renderUrl = process.env.RENDER_EXTERNAL_URL;
    if (!hostedQaMode && renderUrl && !process.env.ENABLE_VITE) {
      const pingUrl = `${renderUrl}/api/health`;
      console.log(`\n🏓 Keep-alive self-ping enabled → ${pingUrl} (every 14 min)`);
      setInterval(async () => {
        try {
          const res = await fetch(pingUrl);
          const body = await res.json() as any;
          if (body?.status === "ok") {
            console.log(`🏓 [keep-alive] Self-ping OK — ${new Date().toISOString()}`);
          } else {
            console.warn(`⚠️ [keep-alive] Self-ping returned degraded status:`, body);
          }
        } catch (e: any) {
          console.warn(`⚠️ [keep-alive] Self-ping failed: ${e?.message}`);
        }
      }, 14 * 60 * 1000); // 14 minutes
    }
  });
  return server;
})();
