// Companies Model
import { mongoose } from "../../db";

export interface Company {
  id: string;
  name: string;
  slug: string; // URL-friendly identifier
  ownerId: string; // User ID of the company owner
  settings?: {
    address?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    country?: string;
    phone?: string;
    email?: string;
    website?: string;
    taxId?: string;
    logoUrl?: string;
    defaultCurrency?: string;
    dashboardComparisonPeriod?: string;
  };
  setupCompleted: boolean; // Whether onboarding wizard has been completed
  setupStep: number; // Current onboarding step (0-6), used to resume wizard
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InsertCompany {
  name: string;
  slug?: string;
  ownerId: string;
  settings?: Company['settings'];
}

const CompanySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  slug: { type: String, required: true },
  ownerId: { type: String, required: true },
  settings: {
    address: String,
    city: String,
    state: String,
    zipCode: String,
    country: String,
    phone: String,
    email: String,
    website: String,
    taxId: String,
    logoUrl: String,
    defaultCurrency: { type: String, default: "PKR" },
    dashboardComparisonPeriod: { type: String, default: "yesterday" },
  },
  isActive: { type: Boolean, default: true },
  setupCompleted: { type: Boolean, default: false }, // Has the onboarding wizard been completed?
  setupStep: { type: Number, default: 0 }, // Current onboarding step progress (0-6)
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

CompanySchema.index({ slug: 1 }, { unique: true });
CompanySchema.index({ ownerId: 1 });

export const CompanyModel = mongoose.models.Company || mongoose.model('Company', CompanySchema);

