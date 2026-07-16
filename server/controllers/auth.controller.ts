import { Request, Response } from "express";
import { AuthService } from "../services/auth.service";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { UserModel } from "../models/user.model";

export class AuthController {
  // 1. REGISTER
  static async register(req: Request, res: Response) {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }
    try {
      const result = await AuthService.register(email, password);
      return res.status(result.success ? 201 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 2. SEND VERIFICATION CODE
  static async sendVerification(req: Request, res: Response) {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }
    try {
      const result = await AuthService.sendVerificationCode(email);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 3. VERIFY CODE
  static async verifyCode(req: Request, res: Response) {
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ success: false, message: "Email and verification code are required" });
    }
    try {
      const result = await AuthService.verifyCode(email, code);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 4. LOGIN
  static async login(req: Request, res: Response) {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }
    try {
      const result = await AuthService.login(email, password);
      if (!result.success) {
        return res.status(401).json(result);
      }

      // Store Refresh Token in HTTP-Only cookie
      if (result.refreshToken) {
        res.cookie("refreshToken", result.refreshToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days matching token lifespan
        });
      }

      return res.status(200).json({
        success: true,
        message: result.message,
        accessToken: result.accessToken,
        user: result.user
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 5. REFRESH TOKEN
  static async refresh(req: Request, res: Response) {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: "Refresh token is required" });
    }
    try {
      const result = await AuthService.refreshToken(refreshToken);
      return res.status(result.success ? 200 : 401).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 5b. LOGOUT
  static async logout(req: Request, res: Response) {
    res.clearCookie("refreshToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax"
    });
    return res.status(200).json({ success: true, message: "Logged out successfully" });
  }

  // 6. FORGOT PASSWORD
  static async forgotPassword(req: Request, res: Response) {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }
    try {
      const result = await AuthService.forgotPassword(email);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 7. VERIFY FORGOT PASSWORD
  static async verifyForgotPassword(req: Request, res: Response) {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ success: false, message: "Email, code, and new password are required" });
    }
    try {
      const result = await AuthService.verifyForgotPasswordAndReset(email, code, newPassword);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 8. CHANGE PASSWORD (Authenticated)
  static async changePassword(req: AuthenticatedRequest, res: Response) {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: "Current and new passwords are required" });
    }

    try {
      const result = await AuthService.changePassword(userId, currentPassword, newPassword);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message || "Internal server error" });
    }
  }

  // 9. GET PROFILE
  static async getProfile(req: AuthenticatedRequest, res: Response) {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    try {
      const user = await UserModel.findById(userId);
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }
      return res.status(200).json({
        success: true,
        user: {
          id: user.id,
          email: user.email,
          role: user.role || "user",
          name: user.name || user.email.split("@")[0],
          avatarUrl: user.avatarUrl || "",
          isVerified: user.isVerified,
        }
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 10. UPDATE PROFILE
  static async updateProfile(req: AuthenticatedRequest, res: Response) {
    const userId = req.user?.userId;
    const { name, role, avatarUrl } = req.body;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    try {
      const updates: any = {};
      if (name !== undefined) updates.name = name;
      if (role !== undefined) updates.role = role;
      if (avatarUrl !== undefined) updates.avatarUrl = avatarUrl;

      await UserModel.update(userId, updates);
      return res.status(200).json({ success: true, message: "Profile updated successfully" });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 11. UPLOAD AVATAR
  static async uploadAvatar(req: AuthenticatedRequest, res: Response) {
    const userId = req.user?.userId;
    const { avatar } = req.body; // avatar is base64 string
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    if (!avatar) {
      return res.status(400).json({ success: false, message: "No avatar data provided" });
    }
    try {
      await UserModel.update(userId, { avatarUrl: avatar });
      return res.status(200).json({ success: true, avatarUrl: avatar, message: "Avatar uploaded successfully" });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 12. ADMIN: LIST ALL USERS
  static async listUsers(req: AuthenticatedRequest, res: Response) {
    try {
      const users = await UserModel.findAll();
      const sanitized = users.map((u: any) => ({
        id: u.id,
        email: u.email,
        name: u.name || u.email.split("@")[0],
        role: u.role || "user",
        isVerified: u.isVerified,
        createdAt: u.createdAt,
      }));
      return res.status(200).json({ success: true, users: sanitized });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 13. ADMIN: GET USER DETAILS
  static async getUserDetails(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    try {
      const user = await UserModel.findById(id);
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }
      return res.status(200).json({
        success: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name || user.email.split("@")[0],
          role: user.role || "user",
          avatarUrl: user.avatarUrl || "",
          isVerified: user.isVerified,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        }
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 14. ADMIN: DELETE USER
  static async deleteUser(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    if (id === req.user?.userId) {
      return res.status(400).json({ success: false, message: "You cannot delete your own account." });
    }
    try {
      const deleted = await UserModel.delete(id);
      if (!deleted) {
        return res.status(404).json({ success: false, message: "User not found" });
      }
      return res.status(200).json({ success: true, message: "User account deleted successfully." });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  // 15. ADMIN: UPDATE USER ROLE
  static async updateUserRole(req: AuthenticatedRequest, res: Response) {
    const { id } = req.params;
    const { role } = req.body;

    if (id === req.user?.userId) {
      return res.status(400).json({ success: false, message: "You cannot change your own authorization clearance level." });
    }

    if (!role || !["admin", "analyst", "user"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid role specified. Must be admin, analyst, or user." });
    }

    try {
      const user = await UserModel.findById(id);
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      await UserModel.update(id, { role: role as "admin" | "analyst" | "user" });
      return res.status(200).json({ success: true, message: `Successfully updated user role to ${role}.` });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
}
