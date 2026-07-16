import { Router } from "express";
import { AuthController } from "../controllers/auth.controller";
import { authMiddleware, roleMiddleware } from "../middleware/auth.middleware";

const router = Router();

// Registration and email verification
router.post("/register", AuthController.register);
router.post("/send-verification", AuthController.sendVerification);
router.post("/verify-code", AuthController.verifyCode);

// Authentication & Session Management
router.post("/login", AuthController.login);
router.post("/refresh", AuthController.refresh);
router.post("/logout", AuthController.logout);

// Password recovery
router.post("/forgot-password", AuthController.forgotPassword);
router.post("/verify-forgot-password", AuthController.verifyForgotPassword);

// Secure, authenticated operations
router.post("/change-password", authMiddleware as any, AuthController.changePassword);

// Profile and Avatar Management (All Roles)
router.get("/profile", authMiddleware as any, AuthController.getProfile);
router.put("/profile", authMiddleware as any, AuthController.updateProfile);
router.post("/profile/avatar", authMiddleware as any, AuthController.uploadAvatar);

// Admin User Management Operations (Admin Only)
router.get("/users", authMiddleware as any, roleMiddleware(["admin"]) as any, AuthController.listUsers);
router.get("/users/:id", authMiddleware as any, roleMiddleware(["admin"]) as any, AuthController.getUserDetails);
router.put("/users/:id/role", authMiddleware as any, roleMiddleware(["admin"]) as any, AuthController.updateUserRole);
router.delete("/users/:id", authMiddleware as any, roleMiddleware(["admin"]) as any, AuthController.deleteUser);

export default router;
