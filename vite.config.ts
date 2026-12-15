import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";
import fs from "fs";

// ✅ Plugin to generate version.json on every build AND inject build ID into sw.js
// This ensures every deployment gets a unique build identifier baked into the SW file bytes,
// which forces the browser to detect and install the new Service Worker.
const versionPlugin: Plugin = {
  name: 'version-plugin',
  apply: 'build',
  enforce: 'post',
  generateBundle() {
    // Use both timestamp and date for maximum uniqueness
    const now = new Date();
    const version = now.toISOString();
    const timestamp = Date.now();
    const buildId = `${timestamp}-${Math.random().toString(36).substr(2, 9)}`;
    
    const versionJson = JSON.stringify({
      version,
      timestamp,
      buildId,
      buildDate: now.toLocaleString(),
      ...(process.env.RENDER_GIT_BRANCH === "qa" && /^[a-f0-9]{40}$/.test(process.env.RENDER_GIT_COMMIT ?? "")
        ? { qaRevision: process.env.RENDER_GIT_COMMIT } : {}),
    }, null, 2);
    
    console.log(`📦 Version plugin: Generated version ${buildId}`);
    
    // ✅ Emit version.json for client-side version polling
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: versionJson,
    });

    // ✅ Inject build ID into sw.js so its BYTES change every build.
    // The browser's SW update algorithm compares file bytes — if nothing changes,
    // it skips the update. By embedding the build ID, we guarantee a byte change.
    try {
      const swSource = fs.readFileSync(
        path.resolve(import.meta.dirname, 'client', 'public', 'sw.js'),
        'utf-8'
      );
      const swWithBuildId = swSource.replace('__SW_BUILD_ID__', `v-${buildId}`);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: swWithBuildId,
      });
      console.log(`📦 Version plugin: Injected build ID into sw.js → v-${buildId}`);
    } catch (err) {
      console.warn('⚠️ Version plugin: Could not inject build ID into sw.js:', err);
    }
  },
};

const localApiHost = process.env.ROTIHAI_LOCAL_QA_MODE ? "127.0.0.1:5002" : "localhost:5002";
// The isolated QA launchers disable envFile loading, including Vite's process-env collection.
const localQaWebDefinitions = process.env.ROTIHAI_LOCAL_QA_MODE ? Object.fromEntries([
  "VITE_API_URL",
  "VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED",
  "VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED",
  "VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED",
].map(name => [`import.meta.env.${name}`, JSON.stringify(process.env[name] ?? "")])) : {};

export default defineConfig({
  plugins: [
    react(),
    runtimeErrorOverlay(),
    versionPlugin,
  ],
  define: {
    ...localQaWebDefinitions,
    // Inject build timestamp for cache-busting (available as import.meta.env.VITE_BUILD_TIME)
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(Date.now().toString()),
    // Safety shim: some libraries reference process.env.NODE_ENV directly.
    // Vite normally replaces process.env.NODE_ENV but this makes it explicit.
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'development'),
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Disable aggressive caching - add timestamp to output files
        entryFileNames: '[name].[hash].js',
        chunkFileNames: '[name].[hash].js',
        assetFileNames: '[name].[hash][extname]',
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5174,
    fs: {
      strict: false,
    },
    allowedHosts: true,
    middlewareMode: false,
    proxy: {
      ...(process.env.VITE_LOCAL_CUSTOMER_OTP_PROXY === "1" ? {
        "/api/user/otp": { target: "http://127.0.0.1:5012", changeOrigin: true },
      } : {}),
      "/api": {
        target: "http://" + localApiHost,
        // Preserve the browser host for the existing same-origin check on local QA requests.
        changeOrigin: !process.env.ROTIHAI_LOCAL_QA_MODE,
        secure: false,
        // Fix ECONNRESET issues on Windows - force agent reuse
        agent: undefined, // Let proxy create its own agent with keep-alive
        configure: (proxy, _options) => {
          proxy.on('proxyReq', (proxyReq, req, _res) => {
            // Force HTTP/1.1 and connection: keep-alive
            proxyReq.setHeader('Connection', 'keep-alive');
          });
          proxy.on('error', (err, _req, res) => {
            console.log('[vite proxy] error:', err);
            if (!res.headersSent) {
              res.writeHead(500, {
                'Content-Type': 'application/json',
              });
            }
            res.end(JSON.stringify({ error: 'Proxy error' }));
          });
        },
      },
      "/ws": { target: "ws://" + localApiHost, ws: true },
      "/uploads": { target: "http://" + localApiHost, changeOrigin: true },
    },
    hmr: process.env.REPLIT_DEV_DOMAIN
      ? {
          host: process.env.REPLIT_DEV_DOMAIN,
          protocol: "wss",
          clientPort: 443,
        }
      : true,
  },
});
