import { Request, Response } from "express";
import { companyService } from "./service";
import { createCompanySchema, updateCompanySchema } from "./validations";

export class CompanyController {
  async create(req: Request, res: Response) {
    try {
      const data = createCompanySchema.parse(req.body);
      const company = await companyService.create(data);
      res.status(201).json(company);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      if (error.code === 11000) {
        return res.status(409).json({ error: "Company with this slug already exists" });
      }
      res.status(500).json({ error: error.message || "Failed to create company" });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const company = await companyService.findById(id);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      res.json(company);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch company" });
    }
  }

  async getBySlug(req: Request, res: Response) {
    try {
      const { slug } = req.params;
      const company = await companyService.findBySlug(slug);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      res.json(company);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch company" });
    }
  }

  async getByOwner(req: Request, res: Response) {
    try {
      const { ownerId } = req.params;
      const companies = await companyService.findByOwner(ownerId);
      res.json(companies);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch companies" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const data = updateCompanySchema.parse(req.body);
      const company = await companyService.update(id, data);
      if (!company) {
        return res.status(404).json({ error: "Company not found" });
      }
      res.json(company);
    } catch (error: any) {
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to update company" });
    }
  }

  async delete(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const deleted = await companyService.delete(id);
      if (!deleted) {
        return res.status(404).json({ error: "Company not found" });
      }
      res.json({ message: "Company deleted successfully" });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to delete company" });
    }
  }
}

export const companyController = new CompanyController();

