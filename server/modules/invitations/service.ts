import { InvitationModel, Invitation, InsertInvitation, generateInvitationToken } from "./models";
import { CreateInvitationInput, AcceptInvitationInput } from "./validations";
import * as crypto from "crypto";
import { subscriptionService } from "../subscriptions/service";
import { storage } from "../../storage";

function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  const obj = doc.toObject ? doc.toObject() : doc;
  if (obj._id) {
    obj.id = obj._id.toString();
    delete obj._id;
  }
  return obj as T;
}

export class InvitationService {
  async create(data: CreateInvitationInput, invitedBy: string): Promise<Invitation> {
    // Check if user already exists in company
    const existingUser = await storage.getUserByEmail(data.email);
    if (existingUser && existingUser.companyId === data.companyId) {
      throw new Error("User already exists in this company");
    }

    // Check if there's already a pending invitation for this email in this company
    const existingInvitation = await InvitationModel.findOne({
      companyId: data.companyId,
      email: data.email,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    });

    if (existingInvitation) {
      throw new Error("A pending invitation already exists for this email");
    }

    // Check subscription user limit
    const userCount = await this.getCompanyUserCount(data.companyId);
    const canAdd = await subscriptionService.canAddUser(data.companyId, userCount);
    if (!canAdd) {
      throw new Error("User limit reached for this subscription plan");
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + data.expiresInDays);

    const invitation: InsertInvitation = {
      companyId: data.companyId,
      email: data.email,
      token: generateInvitationToken(),
      roleId: data.roleId,
      invitedBy,
      expiresAt,
    };

    const newInvitation = new InvitationModel({ ...invitation, id: crypto.randomUUID() });
    const saved = await newInvitation.save();
    return toPlainObject<Invitation>(saved);
  }

  async findByToken(token: string): Promise<Invitation | null> {
    const invitation = await InvitationModel.findOne({ token });
    if (!invitation) return null;

    // Check if expired
    if (invitation.expiresAt < new Date() && invitation.status === 'pending') {
      invitation.status = 'expired';
      await invitation.save();
      return null;
    }

    return toPlainObject<Invitation>(invitation);
  }

  async findByCompanyId(companyId: string, status?: string): Promise<Invitation[]> {
    const query: any = { companyId };
    if (status) query.status = status;
    
    const invitations = await InvitationModel.find(query).sort({ createdAt: -1 });
    return invitations.map(toPlainObject<Invitation>);
  }

  async accept(token: string, data: AcceptInvitationInput): Promise<{ user: any; invitation: Invitation }> {
    const invitation = await InvitationModel.findOne({ token });
    if (!invitation) {
      throw new Error("Invalid invitation token");
    }

    if (invitation.status !== 'pending') {
      throw new Error(`Invitation has been ${invitation.status}`);
    }

    if (invitation.expiresAt < new Date()) {
      invitation.status = 'expired';
      await invitation.save();
      throw new Error("Invitation has expired");
    }

    // Check subscription user limit again
    const userCount = await this.getCompanyUserCount(invitation.companyId);
    const canAdd = await subscriptionService.canAddUser(invitation.companyId, userCount);
    if (!canAdd) {
      throw new Error("User limit reached for this subscription plan");
    }

    // Create user
    const user = await storage.createUserWithPassword({
      email: invitation.email,
      password: data.password,
      firstName: data.firstName,
      lastName: data.lastName,
      companyId: invitation.companyId,
      roleId: invitation.roleId,
    });

    // Mark invitation as accepted
    invitation.status = 'accepted';
    invitation.acceptedAt = new Date();
    invitation.acceptedBy = user.id;
    await invitation.save();

    return {
      user,
      invitation: toPlainObject<Invitation>(invitation),
    };
  }

  async cancel(id: string): Promise<boolean> {
    const invitation = await InvitationModel.findOne({ id });
    if (!invitation || invitation.status !== 'pending') {
      return false;
    }

    invitation.status = 'cancelled';
    invitation.updatedAt = new Date();
    await invitation.save();
    return true;
  }

  private async getCompanyUserCount(companyId: string): Promise<number> {
    // This will be implemented in the user service
    // For now, return a placeholder
    const users = await storage.getUsersByCompanyId?.(companyId) || [];
    return users.length;
  }
}

export const invitationService = new InvitationService();

