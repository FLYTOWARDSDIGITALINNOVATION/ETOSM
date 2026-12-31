require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mongoose = require('mongoose');

async function fixInvoices() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const col = db.collection('invoices');

  const invoices = await col.find({}).toArray();
  let updated = 0;

  for (const inv of invoices) {
    let targetTotal = null;
    const updates = {};

    if (inv.isFromOrder && inv.sourceOrderTotal) {
      targetTotal = Number(Number(inv.sourceOrderTotal).toFixed(2));
    } else if (Array.isArray(inv.items) && inv.items.length > 0) {
      const itemsTaxable = inv.items.reduce((s, it) => s + Number(Number(it.taxableAmount || 0).toFixed(2)), 0);
      const isInterState = Boolean(inv.isInterState);
      const itemsTax = inv.items.reduce((s, it) => s + Number(Number(it.gstAmount ?? it.taxAmount ?? ((Number(it.cgstAmount || 0) + Number(it.sgstAmount || 0) + Number(it.igstAmount || 0)))).toFixed(2)), 0);
      const itemsCgst = isInterState ? 0 : Number((itemsTax / 2).toFixed(2));
      const itemsSgst = isInterState ? 0 : Number((itemsTax - itemsCgst).toFixed(2));
      const itemsIgst = isInterState ? inv.items.reduce((s, it) => s + Number(Number(it.igstAmount || 0).toFixed(2)), 0) : 0;

      const shipTaxable = Number(inv.shippingCharges || 0) > 0 && Number(inv.shippingGstPercent || 0) > 0
        ? Number(Number(inv.shippingTaxable || 0).toFixed(2))
        : 0;
      const untaxedShip = Number(inv.shippingCharges || 0) > 0 && Number(inv.shippingGstPercent || 0) === 0
        ? Number(Number(inv.shippingCharges || 0).toFixed(2))
        : 0;

      const finalCgst = Number((itemsCgst + Number(inv.shippingCgst || 0)).toFixed(2));
      const finalSgst = Number((itemsSgst + Number(inv.shippingSgst || 0)).toFixed(2));
      const finalIgst = Number((itemsIgst + Number(inv.shippingIgst || 0)).toFixed(2));
      const finalTax = isInterState ? finalIgst : Number((finalCgst + finalSgst).toFixed(2));
      const finalTaxable = Number((itemsTaxable + shipTaxable).toFixed(2));

      targetTotal = Number((finalTaxable + finalTax + untaxedShip).toFixed(2));
      updates.taxableSubtotal = finalTaxable;
      updates.cgstTotal = finalCgst;
      updates.sgstTotal = finalSgst;
      updates.igstTotal = finalIgst;
      updates.totalTax = finalTax;
    }

    if (targetTotal !== null && Math.abs(Number(inv.grandTotal || 0) - targetTotal) > 0.001) {
      updates.grandTotal = targetTotal;
      updates.roundOff = 0;
      if (inv.paymentStatus === 'Paid' || Number(inv.amountPaid || 0) === Number(inv.grandTotal || 0)) {
        updates.amountPaid = targetTotal;
        updates.balanceAmount = 0;
      }
      await col.updateOne({ _id: inv._id }, { $set: updates });
      updated++;
      console.log(`Updated ${inv.invoiceNumber}: ${inv.grandTotal} -> ${targetTotal}`);
    }
  }

  console.log(`Done. Total invoices updated: ${updated}`);
  process.exit(0);
}

fixInvoices().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
