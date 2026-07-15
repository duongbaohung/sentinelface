import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { UserModel } from "../models/user.model";

const JWT_SECRET = process.env.JWT_SECRET || "fallback_jwt_secret_key_123";

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    email: string;
    role: string;
    name?: string;
    avatarUrl?: string;
  };
}

export async function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  let token: string | undefined;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else if (req.query && typeof req.query.token === "string") {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ success: false, message: "Unauthorized. Access token is missing or invalid." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; email: string; role?: string };
    
    // Query database to get real-time user profile (role, avatar, name)
    const user = await UserModel.findById(decoded.userId);
    const role = user?.role || decoded.role || "user";
    const name = user?.name || "";
    const avatarUrl = user?.avatarUrl || "";

    req.user = {
      userId: decoded.userId,
      email: decoded.email,
      role,
      name,
      avatarUrl,
    };
    next();
  } catch (error) {
    return res.status(403).json({ success: false, message: "Access token is expired or invalid." });
  }
}

export function roleMiddleware(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized. Please log in." });
    }
    const { role } = req.user;
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. This action is restricted to the following roles: [${allowedRoles.join(", ")}]. Current role is '${role}'.`
      });
    }
    next();
  };
}
