import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { UserModel, IUser } from "../models/user.model";

// Load configuration variables with safe fallbacks
const JWT_SECRET = process.env.JWT_SECRET || "fallback_jwt_secret_key_123";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "fallback_jwt_refresh_secret_key_456";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "15m";
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || "7d";

// Setup mail transporter
const createTransporter = () => {
  const emailUser = process.env.EMAIL_USER;
  const emailPass = process.env.EMAIL_PASS;
  if (emailUser && emailPass) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: emailUser,
        pass: emailPass,
      },
    });
  }
  return null;
};

export class AuthService {
  // Utility: Generate a 6-digit numeric verification code
  static generateNumericCode(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  // Utility: Send verification or reset code email
  static async sendEmail(to: string, subject: string, htmlContent: string, code: string): Promise<boolean> {
    const transporter = createTransporter();
    const emailUser = process.env.EMAIL_USER;
    const emailFrom = process.env.EMAIL_FROM || emailUser || "noreply@sentinelface.ai";
    
    if (!transporter) {
      console.log(`\n============================================\n[EMAIL MOCK - NO SMTP] To: ${to}\nSubject: ${subject}\nVerification Code: ${code}\n============================================\n`);
      return true;
    }

    try {
      await transporter.sendMail({
        from: `SentinelFace Deepfake Shield <${emailFrom}>`,
        to,
        subject,
        html: htmlContent,
      });
      console.log(`[Email] Real verification email successfully sent to ${to}.`);
      return true;
    } catch (error) {
      console.error(`[Email] Failed to send real email to ${to} via SMTP:`, error);
      console.log(`\n[EMAIL FALLBACK] Code for ${to} is: ${code}\n`);
      return false;
    }
  }

  // 1. REGISTER
  static async register(email: string, password: string): Promise<{ success: boolean; message: string; code?: string }> {
    const existingUser = await UserModel.findByEmail(email);
    if (existingUser) {
      return { success: false, message: "Email is already registered" };
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Generate 6-digit verification code (valid for 15 minutes)
    const verificationCode = this.generateNumericCode();
    const expiryTime = new Date();
    expiryTime.setMinutes(expiryTime.getMinutes() + 15);
    const verificationCodeExpires = expiryTime.toISOString();

    // Create pending user
    await UserModel.create({
      email,
      passwordHash,
      verificationCode,
      verificationCodeExpires,
    });

    // Send verification email
    const subject = "SentinelFace - Verify your Account";
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #f0f0f0; border-radius: 8px; background-color: #fcfcfc;">
        <h2 style="color: #4f46e5; text-align: center;">SentinelFace Deepfake Detection</h2>
        <p>Thank you for registering. Please verify your account using the security code below:</p>
        <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 5px; color: #1f2937; margin: 20px 0;">
          ${verificationCode}
        </div>
        <p style="color: #6b7280; font-size: 14px;">This security code is active for 15 minutes. Please do not share this code with anyone.</p>
        <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
        <p style="font-size: 12px; color: #9ca3af; text-align: center;">SentinelFace Security Shield System</p>
      </div>
    `;

    const sent = await this.sendEmail(email, subject, htmlContent, verificationCode);

    const hasSmtp = !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);
    if (!hasSmtp) {
      return {
        success: true,
        message: `[SANDBOX FALLBACK] Account registered. Mock verification code: ${verificationCode}`,
        code: verificationCode,
      };
    } else if (!sent) {
      return {
        success: true,
        message: `[SMTP ERROR FALLBACK] SMTP failed to deliver verification email. Use this mock code: ${verificationCode}`,
        code: verificationCode,
      };
    } else {
      return {
        success: true,
        message: "Account registered successfully. Check your email for the verification code.",
      };
    }
  }

  // 2. SEND VERIFICATION CODE
  static async sendVerificationCode(email: string): Promise<{ success: boolean; message: string; code?: string }> {
    const user = await UserModel.findByEmail(email);
    if (!user) {
      return { success: false, message: "User not found" };
    }

    if (user.isVerified) {
      return { success: false, message: "Account is already verified" };
    }

    const verificationCode = this.generateNumericCode();
    const expiryTime = new Date();
    expiryTime.setMinutes(expiryTime.getMinutes() + 15);

    await UserModel.update(user.id, {
      verificationCode,
      verificationCodeExpires: expiryTime.toISOString(),
    });

    const subject = "SentinelFace - Verification Code";
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #f0f0f0; border-radius: 8px; background-color: #fcfcfc;">
        <h2 style="color: #4f46e5; text-align: center;">SentinelFace Security Shield</h2>
        <p>Your security verification code is:</p>
        <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 5px; color: #1f2937; margin: 20px 0;">
          ${verificationCode}
        </div>
        <p style="color: #6b7280; font-size: 14px;">Code is valid for 15 minutes.</p>
      </div>
    `;

    const sent = await this.sendEmail(email, subject, htmlContent, verificationCode);

    const hasSmtp = !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);
    if (!hasSmtp) {
      return {
        success: true,
        message: `[SANDBOX FALLBACK] Verification code generated. Mock code: ${verificationCode}`,
        code: verificationCode,
      };
    } else if (!sent) {
      return {
        success: true,
        message: `[SMTP ERROR FALLBACK] SMTP failed to deliver verification email. Use this mock code: ${verificationCode}`,
        code: verificationCode,
      };
    } else {
      return {
        success: true,
        message: "Verification code sent successfully to your email.",
      };
    }
  }

  // 3. VERIFY CODE
  static async verifyCode(email: string, code: string): Promise<{ success: boolean; message: string }> {
    const user = await UserModel.findByEmail(email);
    if (!user) {
      return { success: false, message: "User not found" };
    }

    if (user.isVerified) {
      return { success: true, message: "Account is already verified" };
    }

    if (!user.verificationCode || user.verificationCode !== code) {
      return { success: false, message: "Invalid verification code" };
    }

    if (user.verificationCodeExpires && new Date() > new Date(user.verificationCodeExpires)) {
      return { success: false, message: "Verification code has expired" };
    }

    // Update user to verified
    await UserModel.update(user.id, {
      isVerified: true,
      verificationCode: null,
      verificationCodeExpires: null,
    });

    return { success: true, message: "Account verified successfully. You can now log in." };
  }

  // 4. LOGIN
  static async login(email: string, password: string): Promise<{
    success: boolean;
    message: string;
    accessToken?: string;
    refreshToken?: string;
    user?: {
      id: string;
      email: string;
      isVerified: boolean;
      role?: "admin" | "analyst" | "user";
      name?: string;
      avatarUrl?: string;
    };
  }> {
    const user = await UserModel.findByEmail(email);
    if (!user) {
      return { success: false, message: "Invalid email or password" };
    }

    // Check password
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return { success: false, message: "Invalid email or password" };
    }

    // Require account verification
    if (!user.isVerified) {
      return { success: false, message: "Account is pending verification. Please verify your email first." };
    }

    // Generate tokens
    // Access token (short-term)
    const accessToken = jwt.sign(
      { userId: user.id, email: user.email, role: user.role || "user" },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN as any }
    );

    // Refresh token (long-term)
    const refreshToken = jwt.sign(
      { userId: user.id },
      JWT_REFRESH_SECRET,
      { expiresIn: JWT_REFRESH_EXPIRES_IN as any }
    );

    return {
      success: true,
      message: "Log in successful",
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        isVerified: user.isVerified,
        role: user.role || "user",
        name: user.name || user.email.split("@")[0],
        avatarUrl: user.avatarUrl || "",
      },
    };
  }

  // 5. REFRESH TOKEN
  static async refreshToken(token: string): Promise<{ success: boolean; accessToken?: string; message: string }> {
    try {
      const decoded = jwt.verify(token, JWT_REFRESH_SECRET) as { userId: string };
      const user = await UserModel.findById(decoded.userId);
      if (!user) {
        return { success: false, message: "User session not found" };
      }

      // Generate new short-term access token
      const accessToken = jwt.sign(
        { userId: user.id, email: user.email, role: user.role || "user" },
        JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN as any }
      );

      return { success: true, accessToken, message: "Token refreshed successfully" };
    } catch (err) {
      return { success: false, message: "Invalid or expired session. Please log in again." };
    }
  }

  // 6. FORGOT PASSWORD
  static async forgotPassword(email: string): Promise<{ success: boolean; message: string; code?: string }> {
    const user = await UserModel.findByEmail(email);
    if (!user) {
      // For security reasons, don't explicitly say "Email not found" in production,
      // but we will provide friendly logs for local sandbox debugging
      return { success: false, message: "Email not found in our system" };
    }

    // Generate 6-digit forgot password verification code (valid for 15 minutes)
    const forgotPasswordCode = this.generateNumericCode();
    const expiryTime = new Date();
    expiryTime.setMinutes(expiryTime.getMinutes() + 15);

    await UserModel.update(user.id, {
      forgotPasswordCode,
      forgotPasswordCodeExpires: expiryTime.toISOString(),
    });

    const subject = "SentinelFace - Password Reset Verification";
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #f0f0f0; border-radius: 8px; background-color: #fcfcfc;">
        <h2 style="color: #4f46e5; text-align: center;">SentinelFace Security Shield</h2>
        <p>We received a request to reset your password. Use the verification code below to authorize this reset:</p>
        <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 5px; color: #ef4444; margin: 20px 0;">
          ${forgotPasswordCode}
        </div>
        <p style="color: #6b7280; font-size: 14px;">This reset verification code is active for 15 minutes.</p>
        <p style="color: #9ca3af; font-size: 12px;">If you did not request a password reset, please ignore this email.</p>
      </div>
    `;

    const sent = await this.sendEmail(email, subject, htmlContent, forgotPasswordCode);

    const hasSmtp = !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);
    if (!hasSmtp) {
      return {
        success: true,
        message: `[SANDBOX FALLBACK] Reset code generated. Mock code: ${forgotPasswordCode}`,
        code: forgotPasswordCode,
      };
    } else if (!sent) {
      return {
        success: true,
        message: `[SMTP ERROR FALLBACK] SMTP failed to deliver password reset code. Use this mock code: ${forgotPasswordCode}`,
        code: forgotPasswordCode,
      };
    } else {
      return {
        success: true,
        message: "Password reset verification code sent to your email.",
      };
    }
  }

  // 7. VERIFY FORGOT PASSWORD & RESET
  static async verifyForgotPasswordAndReset(email: string, code: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    const user = await UserModel.findByEmail(email);
    if (!user) {
      return { success: false, message: "User not found" };
    }

    if (!user.forgotPasswordCode || user.forgotPasswordCode !== code) {
      return { success: false, message: "Invalid verification code" };
    }

    if (user.forgotPasswordCodeExpires && new Date() > new Date(user.forgotPasswordCodeExpires)) {
      return { success: false, message: "Verification code has expired" };
    }

    // Hash new password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    // Update password & clear forgot password fields
    await UserModel.update(user.id, {
      passwordHash,
      forgotPasswordCode: null,
      forgotPasswordCodeExpires: null,
    });

    return { success: true, message: "Password has been updated successfully. You can now log in." };
  }

  // 8. CHANGE PASSWORD (Authenticated)
  static async changePassword(userId: string, currentPass: string, newPass: string): Promise<{ success: boolean; message: string }> {
    const user = await UserModel.findById(userId);
    if (!user) {
      return { success: false, message: "User not found" };
    }

    const isMatch = await bcrypt.compare(currentPass, user.passwordHash);
    if (!isMatch) {
      return { success: false, message: "Current password does not match" };
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPass, salt);

    await UserModel.update(user.id, { passwordHash });

    return { success: true, message: "Password updated successfully" };
  }
}
