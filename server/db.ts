import fs from "fs";
import path from "path";
import mongoose from "mongoose";

// A robust, typed Hybrid Database supporting real MongoDB via Mongoose or JSON fallback storage
class Collection<T extends { id?: string; [key: string]: any }> {
  private items: T[] = [];
  private name: string;
  private filePath: string;
  private mongooseModel: mongoose.Model<any> | null = null;

  constructor(name: string) {
    this.name = name;
    // We can persist to a temporary JSON file to keep state across server restarts
    this.filePath = path.join(process.cwd(), `data/db_${name}.json`);
    this.load();
  }

  public setMongooseModel(model: mongoose.Model<any>) {
    this.mongooseModel = model;
  }

  private load() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.filePath)) {
        const data = fs.readFileSync(this.filePath, "utf-8");
        this.items = JSON.parse(data);
      }
    } catch (e) {
      console.warn(`[DB] Error loading ${this.name} collection, falling back to memory:`, e);
      this.items = [];
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2), "utf-8");
    } catch (e) {
      console.error(`[DB] Error saving ${this.name} collection:`, e);
    }
  }

  async find(query: Partial<T> = {}): Promise<T[]> {
    if (this.mongooseModel) {
      try {
        const results = await this.mongooseModel.find(query).lean();
        return results.map((r: any) => ({
          ...r,
          id: r.id || r._id?.toString()
        })) as unknown as T[];
      } catch (err: any) {
        console.error(`[DB] Mongoose find error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    return this.items.filter((item) => {
      for (const key in query) {
        if (item[key] !== query[key]) return false;
      }
      return true;
    });
  }

  async findOne(query: Partial<T>): Promise<T | null> {
    if (this.mongooseModel) {
      try {
        const result = await this.mongooseModel.findOne(query).lean();
        if (result) {
          return {
            ...result,
            id: result.id || result._id?.toString()
          } as unknown as T;
        }
        return null;
      } catch (err: any) {
        console.error(`[DB] Mongoose findOne error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    const results = await this.find(query);
    return results.length > 0 ? results[0] : null;
  }

  async findById(id: string): Promise<T | null> {
    if (this.mongooseModel) {
      try {
        const result = await this.mongooseModel.findOne({ id }).lean();
        if (result) {
          return {
            ...result,
            id: result.id || result._id?.toString()
          } as unknown as T;
        }
        return null;
      } catch (err: any) {
        console.error(`[DB] Mongoose findById error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    return this.items.find((item) => item.id === id) || null;
  }

  async create(data: Omit<T, "id"> & { id?: string }): Promise<T> {
    const id = data.id || Math.random().toString(36).substring(2, 11);
    const createdAt = new Date().toISOString();
    const updatedAt = new Date().toISOString();

    if (this.mongooseModel) {
      try {
        const created = await this.mongooseModel.create({
          ...data,
          id,
          createdAt,
          updatedAt
        });
        const result = created.toObject();
        return {
          ...result,
          id: result.id || result._id?.toString()
        } as unknown as T;
      } catch (err: any) {
        console.error(`[DB] Mongoose create error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    const newItem = {
      ...data,
      id,
      createdAt,
      updatedAt,
    } as unknown as T;

    this.items.push(newItem);
    this.save();
    return newItem;
  }

  async updateOne(query: Partial<T>, update: Partial<T>): Promise<boolean> {
    if (this.mongooseModel) {
      try {
        const res = await this.mongooseModel.updateOne(query, {
          $set: {
            ...update,
            updatedAt: new Date().toISOString()
          }
        });
        return res.modifiedCount > 0 || res.matchedCount > 0;
      } catch (err: any) {
        console.error(`[DB] Mongoose updateOne error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    const item = await this.findOne(query);
    if (!item) return false;

    Object.assign(item, {
      ...update,
      updatedAt: new Date().toISOString(),
    });
    this.save();
    return true;
  }

  async deleteOne(query: Partial<T>): Promise<boolean> {
    if (this.mongooseModel) {
      try {
        const res = await this.mongooseModel.deleteOne(query);
        return res.deletedCount > 0;
      } catch (err: any) {
        console.error(`[DB] Mongoose deleteOne error for ${this.name}, falling back to memory:`, err.message);
      }
    }

    const index = this.items.findIndex((item) => {
      for (const key in query) {
        if (item[key] !== query[key]) return false;
      }
      return true;
    });

    if (index === -1) return false;
    this.items.splice(index, 1);
    this.save();
    return true;
  }
}

class DatabaseManager {
  public users: Collection<any>;
  public analyses: Collection<any>;
  private isConnected: boolean = false;
  private useMongoose: boolean = false;

  constructor() {
    this.users = new Collection<any>("users");
    this.analyses = new Collection<any>("analyses");
  }

  async connect(uri: string = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/sentineldemo") {
    console.log(`[Database] Attempting connection to MongoDB at: ${uri}`);
    
    try {
      // Connect to real MongoDB with a short timeout to prevent hang if server is not present
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 2000,
      });
      
      this.isConnected = true;
      this.useMongoose = true;
      
      // Initialize dynamic non-strict schemas
      const dynamicSchema = new mongoose.Schema({ id: { type: String, unique: true } }, { strict: false, timestamps: true });
      
      const UserModel = mongoose.models.User || mongoose.model("User", dynamicSchema);
      const AnalysisModel = mongoose.models.Analysis || mongoose.model("Analysis", dynamicSchema);
      
      this.users.setMongooseModel(UserModel);
      this.analyses.setMongooseModel(AnalysisModel);
      
      console.log(`[Database] Successfully connected to real MongoDB database.`);
    } catch (error: any) {
      console.warn(`[Database] Real MongoDB connection failed (${error.message}). Gracefully falling back to persistent JSON-file storage.`);
      this.isConnected = true; // Set to true so app server keeps going
      this.useMongoose = false;
    }
    
    return this.isConnected;
  }

  get status() {
    return {
      connected: this.isConnected,
      uri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/sentineldemo",
      engine: this.useMongoose ? "Real MongoDB Instance" : "JSON-Persistent + MongoDB Fallback Mode"
    };
  }
}

export const db = new DatabaseManager();
