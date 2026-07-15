import { Router } from "express";
import { DetectorController } from "../controllers/detector.controller";
import { authMiddleware, roleMiddleware } from "../middleware/auth.middleware";

const router = Router();

// Protected route: deepfake forensic analysis
router.post("/analyze", authMiddleware as any, DetectorController.analyze);

// History and statistics routes
router.get("/history", authMiddleware as any, DetectorController.getHistory);
router.delete("/history/:id", authMiddleware as any, DetectorController.deleteHistory);
router.get("/stats", authMiddleware as any, DetectorController.getStats);
router.get("/report/:id/pdf", authMiddleware as any, DetectorController.exportPDF);
router.get("/report/:id/excel", authMiddleware as any, DetectorController.exportExcel);

// FaceForensics++ C23 Configuration management routes (Only admins can write config/test)
router.get("/config", authMiddleware as any, DetectorController.getConfig);
router.post("/config", authMiddleware as any, roleMiddleware(["admin"]) as any, DetectorController.saveConfig);
router.post("/test-python", authMiddleware as any, roleMiddleware(["admin"]) as any, DetectorController.testPython);

export default router;
