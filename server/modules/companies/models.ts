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
  slug: { type: String, required: true, unique: true },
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
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

CompanySchema.index({ slug: 1 }, { unique: true });
CompanySchema.index({ ownerId: 1 });

export const CompanyModel = mongoose.models.Company || mongoose.model('Company', CompanySchema);

