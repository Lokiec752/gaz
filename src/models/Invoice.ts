import mongoose, { Schema } from "mongoose";

type Charges = {
  house22E: number;
  house22H: number;
};

// Number of people living in each house, used to split the fixed fees
export type Residents = {
  house22E: number;
  house22H: number;
};

export type Invoice = {
  id: string; // Mongoose virtual for _id
  userEmail: string;
  date: Date;
  gasFuel: number;
  subscription: number;
  fixedDistribution: number;
  variableDistribution: number;
  meterReading22E: number;
  meterReading22H: number;
  total: number;
  charges: Charges;
  residents?: Residents; // Missing on older invoices, which split fixed fees 50/50
  createdAt: Date;
  updatedAt: Date;
};

// A subschema (not a nested path) so that it stays undefined on older invoices
const ResidentsSchema = new Schema<Residents>(
  {
    house22E: { type: Number, required: true, min: 1 },
    house22H: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const InvoiceSchema = new Schema<Invoice>(
  {
    userEmail: { type: String, required: true, index: true },
    date: { type: Date, default: Date.now },
    gasFuel: { type: Number, required: true, min: 0 },
    subscription: { type: Number, required: true, min: 0 },
    fixedDistribution: { type: Number, required: true, min: 0 },
    variableDistribution: { type: Number, required: true, min: 0 },
    meterReading22E: { type: Number, required: true, min: 0 },
    meterReading22H: { type: Number, required: true, min: 0 },
    total: { type: Number, min: 0, default: 0 }, // Not required since it's auto-calculated
    charges: {
      house22E: { type: Number, required: true, min: 0 },
      house22H: { type: Number, required: true, min: 0 },
    },
    residents: { type: ResidentsSchema, required: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true }, // Include virtuals when converting to JSON
    toObject: { virtuals: true }, // Include virtuals when converting to Object
  }
);

// No pre-save hook needed - calculations are done in the action functions

export const InvoiceModel =
  mongoose.models.Invoice || mongoose.model<Invoice>("Invoice", InvoiceSchema);
