import mongoose, { Schema, Document, Model } from "mongoose";

export type NotificationPriority = "low" | "normal" | "high";

export interface INotification {
  companyId: string;
  userId: string | null;
  type: string;
  title: string;
  message: string;
  meta: any;
  priority: NotificationPriority;
  dedupeHash: string | null;
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface INotificationDocument extends INotification, Document {}

const NotificationSchema = new Schema<INotificationDocument>(
  {
    companyId: { type: String, required: true, index: true },
    userId: { type: String, default: null, index: true },
    type: { type: String, required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    meta: { type: Schema.Types.Mixed, default: null },
    priority: { type: String, enum: ["low", "normal", "high"], default: "normal", required: true },
    dedupeHash: { type: String, default: null, index: true },
    readAt: { type: Date, default: null, index: true },
  },
  {
    collection: "notifications",
    strict: true,
    minimize: false,
    timestamps: true,
  }
);

NotificationSchema.index({ companyId: 1, userId: 1, readAt: 1, createdAt: -1 });
NotificationSchema.index({ companyId: 1, createdAt: -1 });

export const NotificationModel: Model<INotificationDocument> =
  mongoose.models.Notification || mongoose.model<INotificationDocument>("Notification", NotificationSchema);

export default NotificationModel;
