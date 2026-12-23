// Read-only queries for server components. Keep these out of "use server" files:
// everything exported there becomes a publicly callable endpoint.

import { connectToDatabase } from "@/lib/mongodb";
import { type Invoice, InvoiceModel } from "@/models/Invoice";

export async function getTheLastInvoice(): Promise<Invoice | null> {
  try {
    await connectToDatabase();
    const lastInvoice = await InvoiceModel.findOne().sort({ date: -1 }).exec();
    return lastInvoice;
  } catch (error) {
    console.error("Error fetching the last invoice:", error);
    return null;
  }
}

export async function getAllInvoices(): Promise<Invoice[]> {
  await connectToDatabase();
  return InvoiceModel.find().sort({ date: -1 }).exec();
}

export async function getInvoiceById(id: string): Promise<Invoice | null> {
  await connectToDatabase();
  return InvoiceModel.findById(id).exec();
}
