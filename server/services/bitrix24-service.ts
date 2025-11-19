// Bitrix24 CRM Integration Service
// This service syncs employee data with Bitrix24 contacts

import type { Employee } from "@shared/schema";

export class Bitrix24Service {
  private webhookUrl: string;

  constructor() {
    this.webhookUrl = process.env.BITRIX24_WEBHOOK_URL || "";
  }

  /**
   * Check if Bitrix24 connection is configured
   */
  isConfigured(): boolean {
    return this.webhookUrl.length > 0;
  }

  /**
   * Call Bitrix24 REST API method
   */
  private async callMethod(method: string, params: any = {}): Promise<any> {
    if (!this.isConfigured()) {
      throw new Error("Bitrix24 webhook URL not configured");
    }

    try {
      const url = `${this.webhookUrl}/${method}`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      });

      if (!response.ok) {
        throw new Error(`Bitrix24 API error: ${response.statusText}`);
      }

      const data = await response.json();
      
      if (data.error) {
        throw new Error(`Bitrix24 error: ${data.error_description || data.error}`);
      }

      return data.result;
    } catch (error) {
      console.error("Bitrix24 API call error:", error);
      throw error;
    }
  }

  /**
   * Sync employee to Bitrix24 as a contact
   */
  async syncEmployeeToBitrix24(employee: Employee): Promise<string> {
    try {
      const contactData = {
        fields: {
          NAME: employee.firstName,
          LAST_NAME: employee.lastName,
          EMAIL: [{ VALUE: employee.email, VALUE_TYPE: "WORK" }],
          PHONE: employee.phone ? [{ VALUE: employee.phone, VALUE_TYPE: "WORK" }] : [],
          POST: employee.position || "",
          COMMENTS: `Employee ID: ${employee.employeeId}`,
        },
      };

      let contactId: string;

      if (employee.bitrix24Id) {
        // Update existing contact
        await this.callMethod("crm.contact.update", {
          id: employee.bitrix24Id,
          ...contactData,
        });
        contactId = employee.bitrix24Id;
      } else {
        // Create new contact
        contactId = await this.callMethod("crm.contact.add", contactData);
      }

      return contactId;
    } catch (error) {
      console.error("Error syncing employee to Bitrix24:", error);
      throw error;
    }
  }

  /**
   * Sync multiple employees to Bitrix24
   */
  async syncEmployeesToBitrix24(employees: Employee[]): Promise<{
    success: number;
    failed: number;
    errors: string[];
  }> {
    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const employee of employees) {
      try {
        await this.syncEmployeeToBitrix24(employee);
        success++;
      } catch (error: any) {
        failed++;
        errors.push(`${employee.firstName} ${employee.lastName}: ${error.message}`);
      }
    }

    return { success, failed, errors };
  }

  /**
   * Get contact from Bitrix24 by ID
   */
  async getContact(contactId: string): Promise<any> {
    try {
      return await this.callMethod("crm.contact.get", { id: contactId });
    } catch (error) {
      console.error("Error fetching contact from Bitrix24:", error);
      throw error;
    }
  }

  /**
   * Search contacts in Bitrix24 by email
   */
  async searchContactByEmail(email: string): Promise<any[]> {
    try {
      return await this.callMethod("crm.contact.list", {
        filter: { EMAIL: email },
        select: ["ID", "NAME", "LAST_NAME", "EMAIL", "PHONE"],
      });
    } catch (error) {
      console.error("Error searching contacts in Bitrix24:", error);
      throw error;
    }
  }

  /**
   * Create task in Bitrix24 for attendance issues
   */
  async createTask(title: string, description: string, responsibleId?: string): Promise<string> {
    try {
      const taskData = {
        fields: {
          TITLE: title,
          DESCRIPTION: description,
          RESPONSIBLE_ID: responsibleId || 1,
          CREATED_BY: 1,
        },
      };

      return await this.callMethod("tasks.task.add", taskData);
    } catch (error) {
      console.error("Error creating task in Bitrix24:", error);
      throw error;
    }
  }
}

export const bitrix24Service = new Bitrix24Service();
