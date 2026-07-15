/**
 * SentinelFace User Model
 * Includes MongoDB/Mongoose production schema equivalent and the in-memory typed schema.
 */

export interface IUser {
  id: string;
  email: string;
  passwordHash: string;
  isVerified: boolean;
  verificationCode?: string | null;
  verificationCodeExpires?: string | null;
  forgotPasswordCode?: string | null;
  forgotPasswordCodeExpires?: string | null;
  name?: string;
  role?: "admin" | "analyst" | "user";
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * PRODUCTION MONGODB SCHEMA REFERENCE:
 * 
 * import mongoose, { Schema, Document } from "mongoose";
 * 
 * export interface IUserDocument extends Document {
 *   email: string;
 *   passwordHash: string;
 *   isVerified: boolean;
 *   verificationCode?: string | null;
 *   verificationCodeExpires?: Date | null;
 *   forgotPasswordCode?: string | null;
 *   forgotPasswordCodeExpires?: Date | null;
 * }
 * 
 * const UserSchema = new Schema<IUserDocument>({
 *   email: { type: String, required: true, unique: true, lowercase: true, trim: true },
 *   passwordHash: { type: String, required: true },
 *   isVerified: { type: Boolean, default: false },
 *   verificationCode: { type: String, default: null },
 *   verificationCodeExpires: { type: Date, default: null },
 *   forgotPasswordCode: { type: String, default: null },
 *   forgotPasswordCodeExpires: { type: Date, default: null }
 * }, { timestamps: true });
 * 
 * export const UserModel = mongoose.model<IUserDocument>("User", UserSchema);
 */

import { db } from "../db";

export class UserModel {
  static async findByEmail(email: string): Promise<IUser | null> {
    return db.users.findOne({ email: email.toLowerCase() });
  }

  static async findById(id: string): Promise<IUser | null> {
    return db.users.findById(id);
  }

  static async create(user: Omit<IUser, "id" | "createdAt" | "updatedAt" | "isVerified"> & { role?: "admin" | "analyst" | "user"; name?: string; avatarUrl?: string }): Promise<IUser> {
    return db.users.create({
      email: user.email.toLowerCase(),
      passwordHash: user.passwordHash,
      isVerified: false,
      verificationCode: user.verificationCode || null,
      verificationCodeExpires: user.verificationCodeExpires || null,
      forgotPasswordCode: null,
      forgotPasswordCodeExpires: null,
      role: user.role || "user",
      name: user.name || user.email.split("@")[0],
      avatarUrl: user.avatarUrl || "",
    });
  }

  static async update(id: string, updates: Partial<IUser>): Promise<boolean> {
    return db.users.updateOne({ id }, updates);
  }

  static async findAll(): Promise<IUser[]> {
    return db.users.find({});
  }

  static async delete(id: string): Promise<boolean> {
    return db.users.deleteOne({ id });
  }
}
