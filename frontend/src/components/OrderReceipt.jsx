import React from 'react';
import { Printer, X } from 'lucide-react';
import { calculateOrderTotals, calculateLineItemTotals } from '../utils/orderPricing';
import './OrderReceipt.css';

const OrderReceipt = ({ order, items, onClose }) => {
    if (!order) return null;

    const computedTotals = calculateOrderTotals(items || [], order.shippingCost || 0);
    const subtotal = order.subtotal !== undefined ? order.subtotal : computedTotals.subtotal;
    const tax = order.tax !== undefined ? order.tax : computedTotals.tax;
    const shippingCost = order.shippingCost !== undefined ? order.shippingCost : computedTotals.shippingCost;
    const totalAmount = order.totalAmount !== undefined ? order.totalAmount : computedTotals.total;

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="receipt-overlay">
            <div className="receipt-modal">
                <div className="receipt-header-actions no-print">
                    <button className="print-btn" onClick={handlePrint}>
                        <Printer size={18} /> Print Slip
                    </button>
                    <button className="close-btn" onClick={onClose}>
                        <X size={20} />
                    </button>
                </div>

                <div className="receipt-content" id="printable-receipt">
                    <div className="receipt-brand">
                        <h1>Etosm</h1>
                        <p>Order Payment Slip</p>
                    </div>

                    <div className="receipt-meta">
                        <div className="meta-group">
                            <strong>Order Date:</strong>
                            <span>{new Date().toLocaleDateString()}</span>
                        </div>
                        <div className="meta-group">
                            <strong>Order ID:</strong>
                            <span>#PENDING</span>
                        </div>
                    </div>

                    <hr />

                    <div className="receipt-section">
                        <h3>Shipping Details</h3>
                        <p><strong>Name:</strong> {order.shippingAddress.firstName} {order.shippingAddress.lastName}</p>
                        <p><strong>Email:</strong> {order.shippingAddress.email}</p>
                        <p><strong>Phone:</strong> {order.shippingAddress.phone}</p>
                        <p><strong>Address:</strong> 
                            <br />{order.shippingAddress.address}{order.shippingAddress.apartment ? ` (${order.shippingAddress.apartment})` : ''}
                            {order.shippingAddress.locality && <><br />{order.shippingAddress.locality}</>}
                            <br />{[order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.postalCode].filter(Boolean).join(', ')}
                        </p>
                        <p><strong>Method:</strong> {order.shippingMethod.toUpperCase()}</p>
                    </div>

                    {order.billingAddress && order.billingSameAsShipping === false && (
                        <div className="receipt-section">
                            <h3>Billing Details</h3>
                            <p><strong>Name:</strong> {order.billingAddress.firstName} {order.billingAddress.lastName}</p>
                            {order.billingAddress.company && <p><strong>Company:</strong> {order.billingAddress.company}</p>}
                            {order.billingAddress.gstin && <p><strong>GSTIN:</strong> {order.billingAddress.gstin}</p>}
                            <p><strong>Email:</strong> {order.billingAddress.email || order.shippingAddress.email}</p>
                            <p><strong>Phone:</strong> {order.billingAddress.phone || order.shippingAddress.phone}</p>
                            <p><strong>Address:</strong> 
                                <br />{order.billingAddress.address}{order.billingAddress.apartment ? ` (${order.billingAddress.apartment})` : ''}
                                {order.billingAddress.locality && <><br />{order.billingAddress.locality}</>}
                                <br />{[order.billingAddress.city, order.billingAddress.state, order.billingAddress.postalCode].filter(Boolean).join(', ')}
                            </p>
                        </div>
                    )}

                    <div className="receipt-section">
                        <h3>Payment Details</h3>
                        <p><strong>Method:</strong> {order.paymentMethod.toUpperCase()}</p>
                    </div>

                    <div className="receipt-section">
                        <h3>Order Items</h3>
                        <table className="receipt-table">
                            <thead>
                                <tr>
                                    <th>Product</th>
                                    <th>Qty</th>
                                    <th>Price</th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((item, index) => (
                                    <tr key={index}>
                                        <td>
                                            {item.name}
                                            {item.sku != null && <span style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#e3000f' }}>SKU: {item.sku}</span>}
                                            {item.variation && <span style={{ display: 'block', fontSize: '12px', color: '#666' }}>Size: {item.variation}</span>}
                                        </td>
                                        <td>{calculateLineItemTotals(item).qty}</td>
                                        <td>₹{calculateLineItemTotals(item).lineSubtotal.toFixed(2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="receipt-summary">
                        <div className="summary-line">
                            <span>Subtotal:</span>
                            <span>₹{subtotal.toFixed(2)}</span>
                        </div>
                        <div className="summary-line">
                            <span>Shipping:</span>
                            <span>{shippingCost === 0 ? "FREE" : `₹${shippingCost.toFixed(2)}`}</span>
                        </div>
                        <div className="summary-line">
                            <span>GST:</span>
                            <span>₹{tax.toFixed(2)}</span>
                        </div>
                        <hr />
                        <div className="summary-line total">
                            <span>Total:</span>
                            <span>₹{totalAmount.toFixed(2)}</span>
                        </div>
                    </div>

                    <div className="receipt-footer">
                        <p>Thank you for shopping with us!</p>
                        <small>This is a computer-generated document.</small>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default OrderReceipt;
