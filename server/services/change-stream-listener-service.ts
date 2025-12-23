import mongoose from "mongoose";
import { EventEmitter } from "events";

interface ChangeStreamConfig {
  collection: string;
  pipeline?: any[];
  options?: {
    fullDocument?: "default" | "updateLookup" | "whenAvailable";
    resumeAfter?: any; // Resume token
  };
}

interface ChangeEvent {
  type: string; // "insert", "update", "delete", "replace"
  operationType: string;
  documentKey: { _id: any };
  fullDocument?: any;
  updateDescription?: {
    updatedFields: any;
    removedFields: string[];
  };
  companyId?: string;
  collection: string;
}

/**
 * Service for listening to MongoDB Change Streams
 * Provides real-time event notifications for database changes
 */
class ChangeStreamListenerService extends EventEmitter {
  private streams: Map<string, any> = new Map();
  private resumeTokens: Map<string, any> = new Map();
  private isShuttingDown = false;

  /**
   * Start listening to a collection's change stream
   */
  async startListening(config: ChangeStreamConfig): Promise<void> {
    const { collection, pipeline = [], options = {} } = config;

    if (this.streams.has(collection)) {
      console.log(`[ChangeStream] Already listening to ${collection}`);
      return;
    }

    try {
      const db = mongoose.connection.db;
      if (!db) {
        throw new Error("Database not connected");
      }

      // Load resume token if available (fault tolerance)
      const resumeToken = this.resumeTokens.get(collection);
      if (resumeToken) {
        options.resumeAfter = resumeToken;
        console.log(`[ChangeStream] Resuming ${collection} from token`);
      }

      // Create change stream with pipeline
      const changeStream = db.collection(collection).watch(pipeline, {
        fullDocument: "updateLookup", // Get full document on updates
        ...options,
      });

      changeStream.on("change", (change: any) => {
        this.handleChange(collection, change);
      });

      changeStream.on("error", (error: Error) => {
        console.error(`[ChangeStream] Error on ${collection}:`, error);
        this.emit("error", { collection, error });
        
        // Attempt to restart stream after delay
        if (!this.isShuttingDown) {
          setTimeout(() => {
            this.restartStream(collection, config).catch((err) => {
              console.error(`[ChangeStream] Failed to restart ${collection}:`, err);
            });
          }, 5000);
        }
      });

      changeStream.on("close", () => {
        console.log(`[ChangeStream] Stream closed for ${collection}`);
        this.streams.delete(collection);
        
        // Restart if not shutting down
        if (!this.isShuttingDown) {
          setTimeout(() => {
            this.restartStream(collection, config).catch((err) => {
              console.error(`[ChangeStream] Failed to restart ${collection}:`, err);
            });
          }, 5000);
        }
      });

      this.streams.set(collection, changeStream);
      console.log(`[ChangeStream] Started listening to ${collection}`);
    } catch (error: any) {
      console.error(`[ChangeStream] Failed to start listening to ${collection}:`, error);
      throw error;
    }
  }

  /**
   * Handle change event from MongoDB
   */
  private handleChange(collection: string, change: any): void {
    try {
      // Save resume token for fault tolerance
      if (change._id) {
        this.resumeTokens.set(collection, change._id);
      }

      // Extract companyId from document (for multi-tenancy filtering)
      const companyId = this.extractCompanyId(change);

      // Transform change event
      const event: ChangeEvent = {
        type: change.operationType, // "insert", "update", "delete", "replace"
        operationType: change.operationType,
        documentKey: change.documentKey,
        fullDocument: change.fullDocument,
        updateDescription: change.updateDescription,
        companyId,
        collection,
      };

      // Emit collection-specific event
      this.emit(`${collection}.${change.operationType}`, event);

      // Emit generic change event
      this.emit("change", event);
    } catch (error: any) {
      console.error(`[ChangeStream] Error handling change for ${collection}:`, error);
    }
  }

  /**
   * Extract companyId from change document
   */
  private extractCompanyId(change: any): string | undefined {
    // Try fullDocument first (insert/replace)
    if (change.fullDocument?.companyId) {
      return change.fullDocument.companyId;
    }

    // Try updateDescription for updates
    if (change.updateDescription?.updatedFields?.companyId) {
      return change.updateDescription.updatedFields.companyId;
    }

    // For deletes, we need to fetch the document (optional, expensive)
    // For now, return undefined - SSE endpoint will filter by companyId in-memory
    return undefined;
  }

  /**
   * Restart a closed stream
   */
  private async restartStream(collection: string, config: ChangeStreamConfig): Promise<void> {
    console.log(`[ChangeStream] Restarting stream for ${collection}`);
    this.streams.delete(collection);
    await this.startListening(config);
  }

  /**
   * Stop listening to a collection
   */
  stopListening(collection: string): void {
    const stream = this.streams.get(collection);
    if (stream) {
      stream.close();
      this.streams.delete(collection);
      console.log(`[ChangeStream] Stopped listening to ${collection}`);
    }
  }

  /**
   * Graceful shutdown - stop all streams
   */
  shutdown(): void {
    console.log("[ChangeStream] Shutting down all streams...");
    this.isShuttingDown = true;
    
    // Close all streams
    this.streams.forEach((stream) => {
      stream.close();
    });
    
    this.streams.clear();
    console.log("[ChangeStream] All streams stopped");
  }
}

export const changeStreamListenerService = new ChangeStreamListenerService();

