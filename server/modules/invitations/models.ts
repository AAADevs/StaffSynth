// Invitations Model
import { mongoose } from "../../db";
import * as crypto from "crypto";

export interface Invitation {
  id: string;
  companyId: string;
  email: string;
  token: string; // Unique invitation token
  roleId?: number; // Role to assign when accepted
  invitedBy: string; // User ID who sent the invitation
  status: 'pending' | 'accepted' | 'expired' | 'cancelled';
  expiresAt: Date;
  acceptedAt?: Date;
  acceptedBy?: string; // User ID who accepted
  createdAt: Date;
  updatedAt: Date;
}

export interface InsertInvitation {
  companyId: string;
  email: string;
  token: string;
  roleId?: number;
  invitedBy: string;
  expiresAt: Date;
}

// Generate a secure random token
export function generateInvitationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

const InvitationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true },
  email: { type: String, required: true },
  token: { type: String, required: true },
  roleId: Number,
  invitedBy: { type: String, required: true },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'expired', 'cancelled'],
    default: 'pending',
    required: true
  },
  expiresAt: { type: Date, required: true },
  acceptedAt: Date,
  acceptedBy: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

InvitationSchema.index({ token: 1 }, { unique: true });
InvitationSchema.index({ companyId: 1, email: 1 });
InvitationSchema.index({ status: 1, expiresAt: 1 });

export const InvitationModel = mongoose.models.Invitation || mongoose.model('Invitation', InvitationSchema);

