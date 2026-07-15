import bcrypt from "bcryptjs";
import { db } from "./db";

export async function seedUsers() {
  console.log("[Seed] Checking/seeding demo users...");
  try {
    const adminEmail = "admin@sentinelface.com";
    const analystEmail = "analyst@sentinelface.com";
    const userEmail = "user@sentinelface.com";

    // Wait for DB to be initialized
    const adminExists = await db.users.findOne({ email: adminEmail });
    if (!adminExists) {
      console.log("[Seed] Seeding default demo accounts into the database...");
      const salt = await bcrypt.genSalt(10);
      const adminHash = await bcrypt.hash("admin123", salt);
      const analystHash = await bcrypt.hash("analyst123", salt);
      const userHash = await bcrypt.hash("user123", salt);

      await db.users.create({
        id: "usr-admin",
        email: adminEmail,
        passwordHash: adminHash,
        isVerified: true,
        role: "admin",
        name: "Admin Administrator",
        avatarUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=admin",
      });

      await db.users.create({
        id: "usr-analyst",
        email: analystEmail,
        passwordHash: analystHash,
        isVerified: true,
        role: "analyst",
        name: "Lead Analyst Team",
        avatarUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=analyst",
      });

      await db.users.create({
        id: "usr-user",
        email: userEmail,
        passwordHash: userHash,
        isVerified: true,
        role: "user",
        name: "Regular End User",
        avatarUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=user",
      });

      console.log("[Seed] Seeding completed. 3 accounts created:");
      console.log("  - Admin:   admin@sentinelface.com (admin123)");
      console.log("  - Analyst: analyst@sentinelface.com (analyst123)");
      console.log("  - User:    user@sentinelface.com (user123)");
    } else {
      console.log("[Seed] Admin user already exists. Skipping seeding.");
    }
  } catch (error: any) {
    console.error("[Seed] Error during seeding:", error.message);
  }
}
