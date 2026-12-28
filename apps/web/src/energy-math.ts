export interface EnergyInvoiceCalculation {
  calculated: bigint;
  remaining: bigint;
  due: bigint;
}

export function calculateEnergyInvoice(
  wh: bigint,
  ratePerKwh: bigint,
  totalOwed?: bigint,
  totalInvoiced = 0n,
): EnergyInvoiceCalculation {
  if (wh < 0n || ratePerKwh < 0n || totalInvoiced < 0n) {
    throw new Error("Invoice inputs must be non-negative");
  }
  const calculated = (wh * ratePerKwh) / 1000n;
  const outstanding = totalOwed === undefined ? calculated : totalOwed - totalInvoiced;
  const remaining = outstanding > 0n ? outstanding : 0n;
  return {
    calculated,
    remaining,
    due: calculated < remaining ? calculated : remaining,
  };
}
