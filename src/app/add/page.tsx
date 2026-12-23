import { InvoiceForm } from "@/components/InvoiceForm";
import { getTheLastInvoice } from "@/lib/invoices";
import { createInvoice } from "../actions/invoice";

// Used until there is a previous invoice with residents to copy from
const DEFAULT_RESIDENTS = { house22E: 2, house22H: 1 };

export default async function AddInvoicePage() {
  const lastInvoice = await getTheLastInvoice();
  const residents = lastInvoice?.residents ?? DEFAULT_RESIDENTS;
  return (
    <InvoiceForm
      title="Dodaj fakturę"
      submitButtonText="Dodaj fakturę"
      initialFixedDistribution={lastInvoice?.fixedDistribution}
      initialSubscription={lastInvoice?.subscription}
      initialResidents={{
        house22E: residents.house22E,
        house22H: residents.house22H,
      }}
      action={createInvoice}
    />
  );
}
