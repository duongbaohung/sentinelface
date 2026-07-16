import "dotenv/config";
import express from "express";
import path from "path";
import cookieParser from "cookie-parser";
import { createServer as createViteServer } from "vite";
import { db } from "./server/db";
import { seedUsers } from "./server/seed";
import authRoutes from "./server/routes/auth.routes";
import detectorRoutes from "./server/routes/detector.routes";


async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || "3000", 10);

  // Configure cookie-parser
  app.use(cookieParser());

  // Configure JSON and URL-encoded body parsers with limits for handling base64 uploads
  app.use(express.json({ limit: "25mb" }));
  app.use(express.urlencoded({ extended: true, limit: "25mb" }));

  // Initialize Database connection asynchronously to avoid blocking Express server startup
  db.connect().then(() => {
    return seedUsers();
  }).catch((error) => {
    console.error("[Database] Pre-connection / seeding failed:", error);
  });

  // API Routes
  app.use("/api/auth", authRoutes);
  app.use("/api/detector", detectorRoutes);
  app.use("/api/analysis", detectorRoutes);

  // System Health API
  app.get("/api/health", (req, res) => {
    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      database: db.status,
    });
  });

  // Setup Hot-Module-Replacement static dev proxy / production routing
  if (process.env.NODE_ENV !== "production") {
    console.log("[Server] Configuring Vite Dev Middleware...");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("[Server] Configuring production static asset server...");
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`\n======================================================`);
    console.log(`🛡️  SentinelFace Deepfake Detection Shield is ACTIVE`);
    console.log(`📡 Server Port: ${PORT}`);
    console.log(`🔗 API Base:    http://0.0.0.0:${PORT}/api`);
    console.log(`======================================================\n`);
  });
}

startServer().catch((err) => {
  console.error("[Server] Fatal startup error encountered:", err);
});
