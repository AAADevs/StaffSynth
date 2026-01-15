import { CompanyModel, Company, InsertCompany } from "./models";
import { CreateCompanyInput, UpdateCompanyInput } from "./validations";
import * as crypto from "crypto";

function toPlainObject<T>(doc: any): T {
  if (!doc) return doc;
  const obj = doc.toObject ? doc.toObject() : doc;
  if (obj._id) {
    obj.id = obj._id.toString();
    delete obj._id;
  }
  return obj as T;
}

export class CompanyService {
  async create(data: CreateCompanyInput): Promise<Company> {
    // Generate slug from name if not provided
    const slug = data.slug || this.generateSlug(data.name);

    const company: InsertCompany = {
      ...data,
      slug,
    };

    const newCompany = new CompanyModel({ ...company, id: crypto.randomUUID() });
    const saved = await newCompany.save();
    return toPlainObject<Company>(saved);
  }

  async findById(id: string): Promise<Company | null> {
    const company = await CompanyModel.findOne({ id });
    return company ? toPlainObject<Company>(company) : null;
  }

  async findBySlug(slug: string): Promise<Company | null> {
    const company = await CompanyModel.findOne({ slug });
    return company ? toPlainObject<Company>(company) : null;
  }

  async findByOwner(ownerId: string): Promise<Company[]> {
    const companies = await CompanyModel.find({ ownerId, isActive: true });
    return companies.map(toPlainObject<Company>);
  }

  async update(id: string, data: UpdateCompanyInput): Promise<Company | null> {
    const company = await CompanyModel.findOne({ id });
    if (!company) return null;

    // Regenerate slug if name changed
    if (data.name && data.name !== company.name && !data.slug) {
      data.slug = this.generateSlug(data.name);
    }

    Object.assign(company, { ...data, updatedAt: new Date() });
    const updated = await company.save();
    return toPlainObject<Company>(updated);
  }

  async delete(id: string): Promise<boolean> {
    // Soft delete by setting isActive to false
    const result = await CompanyModel.updateOne({ id }, { isActive: false, updatedAt: new Date() });
    return result.modifiedCount > 0;
  }

  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '') // Remove special characters
      .replace(/[\s_-]+/g, '-') // Replace spaces and underscores with hyphens
      .replace(/^-+|-+$/g, '') // Remove leading/trailing hyphens
      + '-' + crypto.randomBytes(4).toString('hex'); // Add random suffix for uniqueness
  }
}

export const companyService = new CompanyService();

