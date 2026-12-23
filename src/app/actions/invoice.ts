"use server";

import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { InvoiceModel, type Residents } from "@/models/Invoice";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

type CreateInvoiceData = {
  userEmail: string;
  gasFuel: number;
  subscription: number;
  fixedDistribution: number;
  variableDistribution: number;
  meterReading22E: number;
  meterReading22H: number;
  date: Date;
};

function calculateGross(net: number): number {
  const vat = 0.23; // 23% VAT
  return parseFloat((net * (1 + vat)).toFixed(2));
}

function invoiceToGross(
  invoice: Omit<CreateInvoiceData, "userEmail" | "date">
): Pick<
  CreateInvoiceData,
  "gasFuel" | "subscription" | "fixedDistribution" | "variableDistribution"
> {
  return {
    gasFuel: calculateGross(invoice.gasFuel),
    subscription: calculateGross(invoice.subscription),
    fixedDistribution: calculateGross(invoice.fixedDistribution),
    variableDistribution: calculateGross(invoice.variableDistribution),
  };
}

// Share of the fixed fees paid by 22H, by number of people in each house.
// Invoices from before residents were tracked keep the original 50/50 split.
function getFixedShare22H(residents?: Residents): number {
  if (!residents) return 0.5;
  return residents.house22H / (residents.house22E + residents.house22H);
}

function calculate22HCharge(
  data: Omit<CreateInvoiceData, "userEmail" | "date">,
  previousMeterReadings: { meterReading22E: number; meterReading22H: number },
  residents?: Residents
): number {
  const { gasFuel, subscription, fixedDistribution, variableDistribution } =
    invoiceToGross(data);

  const fixedShare22H = getFixedShare22H(residents);

  // Calculate actual usage differences
  const usage22H = data.meterReading22H - previousMeterReadings.meterReading22H;
  const usage22E = data.meterReading22E - previousMeterReadings.meterReading22E;

  // Safety check: prevent division by zero or negative usage
  if (usage22E <= 0) {
    console.warn("Invalid usage22E:", usage22E, "Using fallback calculation");
    // Fallback: split everything like the fixed fees if no valid usage data
    const totalInvoiceGross =
      gasFuel + subscription + fixedDistribution + variableDistribution;
    return parseFloat((totalInvoiceGross * fixedShare22H).toFixed(2));
  }

  const usageRatio = usage22H / usage22E;

  const usedGasFuel = gasFuel * usageRatio;
  const fixedTaxes = (subscription + fixedDistribution) * fixedShare22H;
  const variableTaxes = variableDistribution * usageRatio;

  const total22H = usedGasFuel + fixedTaxes + variableTaxes;
  return parseFloat(total22H.toFixed(2));
}

function calculate22ECharge(
  data: Omit<CreateInvoiceData, "userEmail" | "date">,
  total22HCharge: number
): number {
  const { gasFuel, subscription, fixedDistribution, variableDistribution } =
    invoiceToGross(data);

  const totalInvoiceGross =
    gasFuel + subscription + fixedDistribution + variableDistribution;
  const total22E = totalInvoiceGross - total22HCharge;

  return parseFloat(total22E.toFixed(2));
}

async function getPreviousMeterReadings(
  currentDate: Date
): Promise<{ meterReading22E: number; meterReading22H: number }> {
  try {
    await connectToDatabase();

    // Find the most recent invoice before the current date (across all users)
    const previousInvoice = await InvoiceModel.findOne({
      date: { $lt: currentDate },
    })
      .sort({ date: -1 })
      .exec();

    if (previousInvoice) {
      return {
        meterReading22E: previousInvoice.meterReading22E,
        meterReading22H: previousInvoice.meterReading22H,
      };
    }

    // If no previous invoice found, return 0s
    return {
      meterReading22E: 0,
      meterReading22H: 0,
    };
  } catch (error) {
    console.error("Error fetching previous meter readings:", error);
    // Return 0s as fallback
    return {
      meterReading22E: 0,
      meterReading22H: 0,
    };
  }
}

function parseFloatLocale(value: string | null): number {
  if (!value) return 0;
  // Replace all commas with dots for proper parsing
  const normalizedValue = value.toString().replace(/,/g, ".");
  return Number(normalizedValue) || 0;
}

function parseResidents(formData: FormData): Residents {
  const residents = {
    house22E: Number(formData.get("residents22E")),
    house22H: Number(formData.get("residents22H")),
  };
  for (const count of Object.values(residents)) {
    if (!Number.isInteger(count) || count < 1) {
      throw new Error("Number of residents must be a whole number, at least 1");
    }
  }
  return residents;
}

export async function createInvoice(formData: FormData) {
  try {
    // Get user session
    const session = await auth();
    if (!session?.user?.email) {
      throw new Error("Unauthorized");
    }

    // Parse form data
    const formDataParsed = {
      date: new Date(formData.get("date") as string),
      gasFuel: parseFloatLocale(formData.get("gasFuel") as string),
      subscription: parseFloatLocale(formData.get("subscription") as string),
      fixedDistribution: parseFloatLocale(
        formData.get("fixedDistribution") as string
      ),
      variableDistribution: parseFloatLocale(
        formData.get("variableDistribution") as string
      ),
      meterReading22E: parseFloatLocale(
        formData.get("meterReading22E") as string
      ),
      meterReading22H: parseFloatLocale(
        formData.get("meterReading22H") as string
      ),
    };

    const residents = parseResidents(formData);

    // Connect to database first (needed for getting previous readings)
    await connectToDatabase();

    // Get previous meter readings for usage calculation
    const previousMeterReadings = await getPreviousMeterReadings(
      formDataParsed.date
    );

    // Calculate charges using your business logic with previous readings
    const charge22H = calculate22HCharge(
      formDataParsed,
      previousMeterReadings,
      residents
    );
    const charge22E = calculate22ECharge(formDataParsed, charge22H);

    // Calculate total from gross amounts
    const { gasFuel, subscription, fixedDistribution, variableDistribution } =
      invoiceToGross(formDataParsed);
    const total =
      gasFuel + subscription + fixedDistribution + variableDistribution;

    // Create complete invoice data
    const invoiceData = {
      ...formDataParsed,
      userEmail: session.user.email,
      total: parseFloat(total.toFixed(2)),
      charges: {
        house22E: charge22E,
        house22H: charge22H,
      },
      residents,
    };

    // Create and save invoice
    const invoice = new InvoiceModel(invoiceData);
    const savedInvoice = await invoice.save();

    console.log("Invoice created successfully:", savedInvoice._id);

    // Revalidate pages that display invoice data
    revalidatePath("/dashboard");
    revalidatePath("/history");
    revalidatePath("/chart");
  } catch (error) {
    console.error("Error creating invoice:", error);
    // In a real app, you might want to show an error message to the user
    throw error;
  }

  // Redirect to dashboard after successful creation
  redirect("/dashboard");
}

export async function deleteInvoiceById(id: string): Promise<void> {
  // Server actions are public endpoints, so hiding the button is not enough
  const session = await auth();
  if (!session?.user?.isAdmin) {
    throw new Error("Unauthorized");
  }

  await connectToDatabase();
  await InvoiceModel.findByIdAndDelete(id).exec();

  // Revalidate pages that display invoice data
  revalidatePath("/dashboard");
  revalidatePath("/history");
  revalidatePath("/chart");
}

export async function updateInvoice(id: string, formData: FormData) {
  try {
    // Get user session
    const session = await auth();
    if (!session?.user?.email) {
      throw new Error("Unauthorized");
    }

    // Parse form data
    const formDataParsed = {
      date: new Date(formData.get("date") as string),
      gasFuel: parseFloatLocale(formData.get("gasFuel") as string),
      subscription: parseFloatLocale(formData.get("subscription") as string),
      fixedDistribution: parseFloatLocale(
        formData.get("fixedDistribution") as string
      ),
      variableDistribution: parseFloatLocale(
        formData.get("variableDistribution") as string
      ),
      meterReading22E: parseFloatLocale(
        formData.get("meterReading22E") as string
      ),
      meterReading22H: parseFloatLocale(
        formData.get("meterReading22H") as string
      ),
    };

    // Connect to database
    await connectToDatabase();

    // Find the invoice and verify ownership
    const existingInvoice = await InvoiceModel.findById(id);
    if (!existingInvoice) {
      throw new Error("Invoice not found");
    }

    if (existingInvoice.userEmail !== session.user.email) {
      throw new Error("Unauthorized - You can only edit your own invoices");
    }

    // Older invoices have no residents: keep their original 50/50 split
    const residents = existingInvoice.residents
      ? parseResidents(formData)
      : undefined;

    // Get previous meter readings (excluding the current invoice being updated)
    const previousMeterReadings = await getPreviousMeterReadings(
      formDataParsed.date
    );

    // Calculate charges using your business logic with previous readings
    const charge22H = calculate22HCharge(
      formDataParsed,
      previousMeterReadings,
      residents
    );
    const charge22E = calculate22ECharge(formDataParsed, charge22H);

    // Calculate total from gross amounts
    const { gasFuel, subscription, fixedDistribution, variableDistribution } =
      invoiceToGross(formDataParsed);
    const total =
      gasFuel + subscription + fixedDistribution + variableDistribution;

    // Create complete update data
    const updateData = {
      ...formDataParsed,
      total: parseFloat(total.toFixed(2)),
      charges: {
        house22E: charge22E,
        house22H: charge22H,
      },
      ...(residents && { residents }),
    };
    // Update the invoice
    const updatedInvoice = await InvoiceModel.findByIdAndUpdate(
      id,
      updateData,
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    console.log("Invoice updated successfully:", updatedInvoice?._id);

    // Revalidate pages that display invoice data
    revalidatePath("/dashboard");
    revalidatePath("/history");
    revalidatePath("/chart");
  } catch (error) {
    console.error("Error updating invoice:", error);
    throw error;
  }

  // Redirect to dashboard after successful update
  redirect("/dashboard");
}
