import API_BASE_URL from '../apiConfig';
import React, { useState, useEffect } from 'react';
import { useCart } from "../context/CartContext";
import { ChevronLeft, Lock, FileText, ShieldCheck, X } from 'lucide-react';
import { useNavigate, useLocation } from "react-router-dom";
import OrderReceipt from '../components/OrderReceipt';
import { detectPlaceOfSupply } from "../utils/gstStates";
import { calculateOrderTotals, calculateLineItemTotals, resolveItemUnitPrice, resolveItemQuantity } from "../utils/orderPricing";
import { validateAddressDetails, verifyIndianPincodeOnline } from "../utils/addressValidation";
import './Checkout.css';

const loadRazorpay = () => {
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      resolve(true);
    };
    script.onerror = () => {
      resolve(false);
    };
    document.body.appendChild(script);
  });
};

const Checkout = () => {
  const { cart, clearCart } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const user = JSON.parse(localStorage.getItem("user"));

  // Handle Buy Now item (single item checkout)
  const buyNowItem = location.state?.buyNowItem;
  const checkoutItems = buyNowItem ? [buyNowItem] : cart;

  // Get previous addresses from localStorage
  const previousAddresses = user ? JSON.parse(localStorage.getItem(`addresses_${user.email}`)) || [] : [];

  // State for selection logic
  const [selectedShipping, setSelectedShipping] = useState('standard');
  const [selectedPayment, setSelectedPayment] = useState('razorpay');
  const [showReceipt, setShowReceipt] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreeOrderDetails, setAgreeOrderDetails] = useState(false);
  const [useExistingAddress, setUseExistingAddress] = useState(previousAddresses.length > 0);
  const [selectedPreviousAddress, setSelectedPreviousAddress] = useState(previousAddresses.length > 0 ? 0 : null);
  const [storeSettings, setStoreSettings] = useState({ standardShippingPrice: 0 });

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/settings`);
        if (res.ok) {
          const data = await res.json();
          setStoreSettings({
            standardShippingPrice: data.standardShippingPrice ?? 0
          });
        }
      } catch (err) {
        console.error("Failed to fetch settings", err);
      }
    };
    fetchSettings();
  }, []);

  // State for shipping information
  const [shippingInfo, setShippingInfo] = useState({
    firstName: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].firstName || '' : '',
    lastName: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].lastName || '' : '',
    email: user?.email || '',
    phone: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].phone || '' : '',
    address: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].address || '' : '',
    apartment: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].apartment || '' : '',
    locality: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].locality || '' : '',
    city: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].city || '' : '',
    state: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].state || '' : '',
    postalCode: useExistingAddress && previousAddresses.length > 0 ? previousAddresses[0].postalCode || '' : ''
  });

  const [billingSameAsShipping, setBillingSameAsShipping] = useState(true);
  const [pinStatus, setPinStatus] = useState({ checking: false, valid: null, message: "" });
  const [verifyingAddress, setVerifyingAddress] = useState(false);
  const [billingInfo, setBillingInfo] = useState({
    firstName: '',
    lastName: '',
    email: user?.email || '',
    phone: '',
    company: '',
    gstin: '',
    address: '',
    apartment: '',
    locality: '',
    city: '',
    state: '',
    postalCode: ''
  });

  const handleShippingChange = (e) => {
    const { name, value } = e.target;
    setShippingInfo(prev => ({ ...prev, [name]: value }));
  };

  const handleBillingChange = (e) => {
    const { name, value } = e.target;
    setBillingInfo(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectPreviousAddress = (index) => {
    const addr = previousAddresses[index];
    setSelectedPreviousAddress(index);
    setShippingInfo({
      firstName: addr.firstName || '',
      lastName: addr.lastName || '',
      email: addr.email || '',
      phone: addr.phone || '',
      address: addr.address || '',
      apartment: addr.apartment || '',
      locality: addr.locality || '',
      city: addr.city || '',
      state: addr.state || '',
      postalCode: addr.postalCode || ''
    });
  };

  // Calculations (shared single source of truth)
  const { subtotal, shippingCost, tax, total } = calculateOrderTotals(
    checkoutItems,
    storeSettings.standardShippingPrice
  );

  const handlePlaceOrder = async () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    const shippingCheck = validateAddressDetails(shippingInfo, "Shipping", { requireLocality: true });
    if (!shippingCheck.valid) {
      alert(shippingCheck.message);
      return;
    }

    if (!billingSameAsShipping) {
      const billingCheck = validateAddressDetails(billingInfo, "Billing", { requireLocality: false });
      if (!billingCheck.valid) {
        alert(billingCheck.message);
        return;
      }
    }

    setVerifyingAddress(true);
    try {
      const pinVerify = await verifyIndianPincodeOnline(shippingInfo.postalCode, shippingInfo.state);
      if (!pinVerify.valid) {
        setPinStatus({ checking: false, valid: false, message: pinVerify.message });
        alert(pinVerify.message);
        return;
      }
      if (!pinVerify.offlineFallback && pinVerify.state) {
        setPinStatus({
          checking: false,
          valid: true,
          message: `Verified: ${pinVerify.district ? `${pinVerify.district}, ` : ""}${pinVerify.state}`,
        });
      }

      if (!billingSameAsShipping) {
        const billingPinVerify = await verifyIndianPincodeOnline(billingInfo.postalCode, billingInfo.state);
        if (!billingPinVerify.valid) {
          alert(`Billing: ${billingPinVerify.message}`);
          return;
        }
      }
    } finally {
      setVerifyingAddress(false);
    }

    // Save address for future use
    const addresses = [...previousAddresses];
    const addressExists = addresses.some(addr => addr.address === shippingInfo.address);
    if (!addressExists) {
      addresses.push(shippingInfo);
      localStorage.setItem(`addresses_${user.email}`, JSON.stringify(addresses));
    }

    setAgreeTerms(false);
    setAgreeOrderDetails(false);
    setShowTermsModal(true);
  };

  const proceedToRazorpayPayment = async () => {
    const placeDatabaseOrder = async (paymentDetails = {}) => {
      try {
        const activeBilling = billingSameAsShipping ? shippingInfo : billingInfo;
        const detectedPos = detectPlaceOfSupply({
          gstin: activeBilling.gstin || "",
          state: activeBilling.state || shippingInfo.state || "",
          pincode: activeBilling.postalCode || shippingInfo.postalCode || "",
          address: `${activeBilling.address || ""} ${shippingInfo.address || ""}`
        });

        const websiteInvoiceNumber = `INV-${Math.floor(100000 + Math.random() * 900000)}`;
        const perItemShipping = checkoutItems.length > 0 ? shippingCost / checkoutItems.length : 0;
        const orderPromises = checkoutItems.map(item => {
          const line = calculateLineItemTotals(item);
          const lineOrderTotals = calculateOrderTotals([item], perItemShipping);
          return fetch(`${API_BASE_URL}/orders`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              productName: item.name || item.productName || item.title || "Product Item",
              productId: item.productId || item._id || item.id || "N/A",
              sku: item.sku !== undefined ? item.sku : undefined,
              quantity: resolveItemQuantity(item),
              price: line.lineSubtotal,
              userEmail: user.email,
              userName: user.name || `${shippingInfo.firstName} ${shippingInfo.lastName}`,
              phone: shippingInfo.phone,
              shippingAddress: shippingInfo,
              billingAddress: billingSameAsShipping ? shippingInfo : billingInfo,
              billingSameAsShipping: billingSameAsShipping,
              placeOfSupply: detectedPos.placeOfSupply,
              isInterState: detectedPos.isInterState,
              shippingMethod: selectedShipping,
              paymentMethod: selectedPayment,
              shippingCost: perItemShipping,
              cartItemCount: checkoutItems.length,
              tax: lineOrderTotals.tax,
              totalAmount: lineOrderTotals.total,
              variation: item.variation || item.size,
              invoiceNumber: websiteInvoiceNumber,
              razorpayPaymentId: paymentDetails.razorpay_payment_id || undefined,
              razorpayOrderId: paymentDetails.razorpay_order_id || undefined,
              razorpaySignature: paymentDetails.razorpay_signature || undefined
            })
          });
        });

        const responses = await Promise.all(orderPromises);
        const failedRes = responses.find((r) => !r.ok);
        if (failedRes) {
          const errBody = await failedRes.json().catch(() => ({}));
          throw new Error(errBody.message || `Order creation failed (${failedRes.status})`);
        }
        const firstOrderData = await responses[0].json();
        const dbOrderId = firstOrderData?._id || '';
        if (clearCart && !buyNowItem) clearCart();
        navigate('/order-success', {
          state: {
            purchasedItems: checkoutItems,
            invoiceNumber: websiteInvoiceNumber,
            dbOrderId: dbOrderId,
            razorpayPaymentId: paymentDetails.razorpay_payment_id
          }
        });
      } catch (error) {
        console.error("Order failed:", error);
        alert(error.message || "Failed to place order. Please try again.");
      }
    };

    if (selectedPayment === 'razorpay') {
      const res = await loadRazorpay();
      if (!res) {
        alert("Razorpay SDK failed to load. Are you online?");
        return;
      }

      try {
        // 1. Create order on backend (server recalculates total from DB Product price, qty, GST & shipping)
        const orderRes = await fetch(`${API_BASE_URL}/payment/razorpay/order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerName: `${shippingInfo.firstName} ${shippingInfo.lastName}`.trim() || user?.name || "",
            userEmail: user?.email || shippingInfo.email || "",
            items: checkoutItems.map((item) => ({
              productId: item.productId || item._id || item.id,
              qty: resolveItemQuantity(item),
              unitPrice: resolveItemUnitPrice(item),
              gstPercent: item.gstPercent !== undefined ? item.gstPercent : 18
            }))
          })
        });
        const orderData = await orderRes.json();

        if (!orderData || !orderData.id) {
          alert("Server error. Please try again.");
          return;
        }

        // 2. Open Razorpay Checkout Modal
        const options = {

          key: 'rzp_live_T1px3FgPWmGoPr', // Live Key ID
          amount: orderData.amount,
          currency: orderData.currency,
          name: "ETOSM Technology",
          description: "Order Payment",
          image: "/logo1.png",
          order_id: orderData.id,
          handler: async function (response) {
            try {
              // 3. Verify Payment
              const verifyRes = await fetch(`${API_BASE_URL}/payment/razorpay/verify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                })
              });
              const verifyData = await verifyRes.json().catch(() => ({}));

              if (verifyRes.ok && verifyData.success) {
                await placeDatabaseOrder({
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_signature: response.razorpay_signature
                });
              } else {
                alert(verifyData.message || "Payment Verification Failed!");
              }
            } catch (verifyErr) {
              console.error("Payment verification error:", verifyErr);
              alert("Payment succeeded, but verification failed. Please contact support.");
            }
          },
          prefill: {
            name: `${shippingInfo.firstName} ${shippingInfo.lastName}`,
            email: shippingInfo.email,
            contact: shippingInfo.phone
          },
          theme: {
            color: "#c71585"
          }
        };

        const paymentObject = new window.Razorpay(options);
        paymentObject.on('payment.failed', function (response) {
          console.error("Razorpay payment failed:", response?.error);
          alert(response?.error?.description || "Payment failed. Please try again.");
        });
        paymentObject.open();

      } catch (error) {
        console.error("Payment Error:", error);
        alert("Something went wrong with the payment gateway.");
      }
    }
  };

  return (
    <div className="checkout-page">
      <div className="checkout-container">

        {/* Navigation */}
        <div className="back-to-cart" onClick={() => navigate("/cart")}>
          <ChevronLeft size={18} /> Back to Cart
        </div>

        <h1 className="checkout-title">Secure Checkout</h1>

        <div className="checkout-grid">

          {/* LEFT COLUMN: FORMS */}
          <div className="checkout-main">

            {/* Step 1: Shipping Information */}
            <section className="checkout-card">
              <div className="step-header">
                <span className="step-num">1</span>
                <h3>Shipping Information</h3>
              </div>

              {/* Previous Addresses Option */}
              {previousAddresses.length > 0 && (
                <div style={{ marginBottom: '20px', paddingBottom: '20px', borderBottom: '1px solid #eee' }}>
                  <div style={{ marginBottom: '10px' }}>
                    <input
                      type="radio"
                      checked={useExistingAddress}
                      onChange={() => setUseExistingAddress(true)}
                      style={{ marginRight: '10px' }}
                    />
                    <label style={{ fontWeight: '500' }}>Use Previous Address</label>
                  </div>
                  {useExistingAddress && (
                    <div style={{ marginLeft: '25px', marginBottom: '15px' }}>
                      {previousAddresses.map((addr, idx) => (
                        <div key={idx} style={{ marginBottom: '10px', padding: '10px', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer' }}
                          onClick={() => handleSelectPreviousAddress(idx)}>
                          <input
                            type="radio"
                            checked={selectedPreviousAddress === idx}
                            onChange={() => handleSelectPreviousAddress(idx)}
                            style={{ marginRight: '10px' }}
                          />
                          <label style={{ cursor: 'pointer', display: 'inline-block', verticalAlign: 'top' }}>
                            <div style={{ fontWeight: '600', marginBottom: '2px' }}>{addr.firstName} {addr.lastName}</div>
                            <div>{addr.address}{addr.apartment ? ` (${addr.apartment})` : ''}</div>
                            {addr.locality && <div>{addr.locality}</div>}
                            <div>{[addr.city, addr.state, addr.postalCode].filter(Boolean).join(', ')}</div>
                            <div style={{ color: '#64748b', fontSize: '13px', marginTop: '4px' }}>Phone: {addr.phone}</div>
                          </label>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ marginTop: '10px' }}>
                    <input
                      type="radio"
                      checked={!useExistingAddress}
                      onChange={() => setUseExistingAddress(false)}
                      style={{ marginRight: '10px' }}
                    />
                    <label style={{ fontWeight: '500' }}>Use New Address</label>
                  </div>
                </div>
              )}

              <div className="input-grid">
                <div className="field">
                  <label>First Name</label>
                  <input
                    type="text"
                    name="firstName"
                    placeholder="First Name"
                    value={shippingInfo.firstName}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field">
                  <label>Last Name</label>
                  <input
                    type="text"
                    name="lastName"
                    placeholder="Last Name"
                    value={shippingInfo.lastName}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field full">
                  <label>Email Address</label>
                  <input
                    type="email"
                    name="email"
                    placeholder="example@gmail.com"
                    value={shippingInfo.email}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field full">
                  <label>Phone Number</label>
                  <input
                    type="tel"
                    name="phone"
                    placeholder="+91 xxxxxxxxxx"
                    value={shippingInfo.phone}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field full">
                  <label>Street Address</label>
                  <input
                    type="text"
                    name="address"
                    placeholder="123 Main Street"
                    value={shippingInfo.address}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field">
                  <label>Apartment, suite, etc. (optional)</label>
                  <input
                    type="text"
                    name="apartment"
                    placeholder="Apt 4B"
                    value={shippingInfo.apartment}
                    onChange={handleShippingChange}
                  />
                </div>
                <div className="field">
                  <label>Locality</label>
                  <input
                    type="text"
                    name="locality"
                    placeholder="Locality / Area"
                    value={shippingInfo.locality}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field">
                  <label>City</label>
                  <input
                    type="text"
                    name="city"
                    placeholder="City"
                    value={shippingInfo.city}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field">
                  <label>State</label>
                  <input
                    type="text"
                    name="state"
                    placeholder="State"
                    value={shippingInfo.state}
                    onChange={handleShippingChange}
                    required
                  />
                </div>
                <div className="field full">
                  <label>Postal Code</label>
                  <input
                    type="text"
                    name="postalCode"
                    maxLength={6}
                    placeholder="6-digit Indian PIN Code"
                    value={shippingInfo.postalCode}
                    onChange={(e) => {
                      handleShippingChange(e);
                      setPinStatus({ checking: false, valid: null, message: "" });
                    }}
                    required
                  />
                  {pinStatus.message && (
                    <small
                      style={{
                        display: "block",
                        marginTop: "4px",
                        fontWeight: 600,
                        color: pinStatus.valid ? "#10b981" : "#e3000f",
                      }}
                    >
                      {pinStatus.valid ? `✓ ${pinStatus.message}` : pinStatus.message}
                    </small>
                  )}
                </div>
              </div>

              {/* Billing Address Toggle */}
              <div style={{ margin: "20px 0 10px 0", padding: "14px", background: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", fontWeight: "600", fontSize: "14px", color: "#1e293b" }}>
                  <input
                    type="checkbox"
                    id="sameBilling"
                    checked={billingSameAsShipping}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setBillingSameAsShipping(checked);
                      if (checked) {
                        setBillingInfo({ ...shippingInfo, company: '', gstin: '' });
                      }
                    }}
                    style={{ accentColor: "#e3000f", width: "17px", height: "17px", cursor: "pointer" }}
                  />
                  <span>Billing address is the same as shipping address</span>
                </label>

                {!billingSameAsShipping && (
                  <div style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px dashed #cbd5e1" }}>
                    <h4 style={{ margin: "0 0 12px 0", fontSize: "14px", color: "#e3000f" }}>Separate Billing Address (Buyer Details)</h4>
                    <div className="input-grid">
                      <div className="field">
                        <label>First Name</label>
                        <input
                          type="text"
                          name="firstName"
                          placeholder="First Name"
                          value={billingInfo.firstName}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>Last Name</label>
                        <input
                          type="text"
                          name="lastName"
                          placeholder="Last Name"
                          value={billingInfo.lastName}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>Company / Firm (Optional)</label>
                        <input
                          type="text"
                          name="company"
                          placeholder="Company name"
                          value={billingInfo.company}
                          onChange={handleBillingChange}
                        />
                      </div>
                      <div className="field">
                        <label>GSTIN (Optional)</label>
                        <input
                          type="text"
                          name="gstin"
                          placeholder="GST Number"
                          value={billingInfo.gstin}
                          onChange={handleBillingChange}
                        />
                      </div>
                      <div className="field full">
                        <label>Billing Phone Number</label>
                        <input
                          type="tel"
                          name="phone"
                          placeholder="+91 xxxxxxxxxx"
                          value={billingInfo.phone}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field full">
                        <label>Billing Street Address</label>
                        <input
                          type="text"
                          name="address"
                          placeholder="Street address, building, floor"
                          value={billingInfo.address}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>Apartment, suite, etc. (optional)</label>
                        <input
                          type="text"
                          name="apartment"
                          placeholder="Suite / Apt"
                          value={billingInfo.apartment}
                          onChange={handleBillingChange}
                        />
                      </div>
                      <div className="field">
                        <label>Locality</label>
                        <input
                          type="text"
                          name="locality"
                          placeholder="Area / Locality"
                          value={billingInfo.locality}
                          onChange={handleBillingChange}
                        />
                      </div>
                      <div className="field">
                        <label>City</label>
                        <input
                          type="text"
                          name="city"
                          placeholder="City"
                          value={billingInfo.city}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>State</label>
                        <input
                          type="text"
                          name="state"
                          placeholder="State"
                          value={billingInfo.state}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                      <div className="field full">
                        <label>Postal Code</label>
                        <input
                          type="text"
                          name="postalCode"
                          placeholder="Postal Code"
                          value={billingInfo.postalCode}
                          onChange={handleBillingChange}
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Step 2: Shipping Method */}
            <section className="checkout-card">
              <div className="step-header">
                <span className="step-num">2</span>
                <h3>Shipping Method</h3>
              </div>
              <div className="method-selection-container">
                <label className={`method-option ${selectedShipping === 'standard' ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="shipping"
                    onChange={() => setSelectedShipping('standard')}
                    checked={selectedShipping === 'standard'}
                  />
                  <span className="custom-radio"></span>
                  <div className="method-details">
                    <span className="method-title">Standard Shipping <span className="method-time">5-7 business days</span></span>
                  </div>
                  <span className={`method-price ${storeSettings.standardShippingPrice === 0 ? 'free' : ''}`}>
                    {storeSettings.standardShippingPrice === 0 ? 'FREE' : `₹${storeSettings.standardShippingPrice.toFixed(2)}`}
                  </span>
                </label>
              </div>
            </section>

            {/* Step 3: Payment Method */}
            <section className="checkout-card">
              <div className="step-header">
                <span className="step-num">3</span>
                <h3>Payment Method</h3>
              </div>
              <div className="payment-selection-container">

                {/* 1. Pay Online (Razorpay) */}
                <label className={`method-option ${selectedPayment === 'razorpay' ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="payment"
                    onChange={() => setSelectedPayment('razorpay')}
                    checked={selectedPayment === 'razorpay'}
                  />
                  <span className="custom-radio"></span>
                  <div className="method-details">
                    <span className="method-title">Pay Online (UPI, Cards, Netbanking)</span>
                    <p className="method-desc" style={{ fontSize: '12px', color: '#64748b', margin: '2px 0 0 0' }}>
                      Secure payments via Razorpay.
                    </p>
                  </div>
                  <div className="card-icons">
                    <img src="https://upload.wikimedia.org/wikipedia/commons/5/5e/Visa_Inc._logo.svg" alt="Visa" />
                    <img src="https://upload.wikimedia.org/wikipedia/commons/2/2a/Mastercard-logo.svg" alt="Mastercard" />
                    <img src="https://upload.wikimedia.org/wikipedia/commons/f/f2/Google_Pay_Logo.svg" alt="GPay" style={{ height: '16px', marginLeft: '5px' }} />
                  </div>
                </label>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: ORDER SUMMARY */}
          <aside className="checkout-sidebar">
            <div className="summary-card">
              <h3>Order Summary</h3>

              <div className="itemized-list">
                {checkoutItems.map((item, idx) => (
                  <div key={item._id || item.productId || item.id || idx} className="summary-product">
                    {/* ✅ Robust Image Loading Logic */}
                    <img
                      src={(item.image || item.img || "").startsWith("/")
                        ? `${API_BASE_URL}${item.image || item.img}`
                        : (item.image || item.img || "https://via.placeholder.com/80")}
                      alt={item.name}
                    />
                    <div className="sp-details">
                      <p className="sp-name">{item.name}</p>
                      <p className="sp-qty">Qty: {resolveItemQuantity(item)}</p>
                      <p className="sp-price">₹{resolveItemUnitPrice(item).toFixed(2)} <span style={{ fontSize: '10px', color: '#6b7280', fontWeight: 'normal' }}>(excl. {item.gstPercent !== undefined ? item.gstPercent : 18}% GST)</span></p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="summary-totals">
                <div className="total-row">
                  <span>Subtotal</span>
                  <span>₹{subtotal.toFixed(2)}</span>
                </div>
                <div className="total-row">
                  <span>Shipping</span>
                  <span className={shippingCost === 0 ? "free" : ""}>
                    {shippingCost === 0 ? "FREE" : `₹${shippingCost.toFixed(2)}`}
                  </span>
                </div>
                <div className="total-row">
                  <span>GST</span>
                  <span>₹{tax.toFixed(2)}</span>
                </div>
                <hr />
                <div className="total-row final">
                  <span>Total</span>
                  <span>₹{total.toFixed(2)}</span>
                </div>
              </div>

              <div className="checkout-actions">
                <button
                  className="preview-slip-btn"
                  onClick={() => setShowReceipt(true)}
                  disabled={!shippingInfo.firstName || !shippingInfo.address || !shippingInfo.phone}
                >
                  <FileText size={16} /> Preview Slip
                </button>
                <button className="place-order-btn" onClick={handlePlaceOrder}>
                  <Lock size={16} />
                  Place Order
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {showReceipt && (
        <OrderReceipt
          order={{
            shippingAddress: shippingInfo,
            billingAddress: billingSameAsShipping ? shippingInfo : billingInfo,
            billingSameAsShipping: billingSameAsShipping,
            shippingMethod: selectedShipping,
            paymentMethod: selectedPayment,
            subtotal,
            shippingCost,
            tax,
            totalAmount: total
          }}
          items={checkoutItems}
          onClose={() => setShowReceipt(false)}
        />
      )}

      {showTermsModal && (
        <div className="terms-modal-overlay" onClick={() => setShowTermsModal(false)}>
          <div className="terms-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="terms-modal-header">
              <div className="terms-modal-title">
                <ShieldCheck size={20} color="#d90429" />
                <h3>Terms & Conditions</h3>
              </div>
              <button
                type="button"
                className="terms-modal-close"
                onClick={() => setShowTermsModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="terms-modal-body">
              <div className="terms-scroll-box">
                <h4>OVERVIEW</h4>
                <p>
                  By accessing or using our site and/or purchasing products or services from us, you engage in our “Service” and agree to be bound by these Terms of Service (“Terms”), including all additional terms, conditions, and policies referenced herein or available via hyperlink. These Terms apply to all users of the site, including but not limited to browsers, vendors, customers, merchants, and content contributors.
                </p>
                <p>
                  Please read these Terms of Service carefully before accessing or using our website. By accessing or using any part of the site, you agree to be bound by these Terms of Service. If you do not agree to all the terms and conditions of this agreement, then you may not access the website or use any services. If these Terms of Service are considered an offer, acceptance is expressly limited to these Terms of Service.
                </p>
                <p>
                  Any new features or tools which are added to the current store shall also be subject to the Terms of Service. You can review the most current version of the Terms of Service at any time on this page. We reserve the right to update, change or replace any part of these Terms of Service by posting updates and/or changes to our website. It is your responsibility to check this page periodically for changes. Your continued use of or access to the website following the posting of any changes constitutes acceptance of those changes.
                </p>

                <h4>MODIFICATIONS TO THE SERVICE AND PRICES</h4>
                <p>
                  Prices for our products are subject to change without notice. We reserve the right at any time to modify or discontinue the Service (or any part or content thereof) without notice at any time. We shall not be liable to you or to any third-party for any modification, price change, suspension or discontinuance of the Service.
                </p>

                <h4>PERSONAL INFORMATION</h4>
                <p>
                  Your submission of personal information through the store is governed by our Privacy Policy.
                </p>

                <h4>ACCURACY OF BILLING AND ACCOUNT INFORMATION</h4>
                <p>
                  We reserve the right to refuse any order you place with us. We may, in our sole discretion, limit or cancel quantities purchased per person, per household or per order. These restrictions may include orders placed by or under the same customer account, the same credit card, and/or orders that use the same billing and/or shipping address. In the event that we make a change to or cancel an order, we may attempt to notify you by contacting the e-mail and/or billing address/phone number provided at the time the order was made. We reserve the right to limit or prohibit orders that, in our sole judgment, appear to be placed by dealers, resellers or distributors.
                </p>
                <p>
                  You agree to provide current, complete and accurate purchase and account information for all purchases made at our store. You agree to promptly update your account and other information, including your email address and credit card numbers and expiration dates, so that we can complete your transactions and contact you as needed.
                </p>
                <p>
                  For more detail, please review our Returns Policy.
                </p>
              </div>

              <div className="terms-checkbox-group">
                <label className="terms-check-item">
                  <input
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                  />
                  <span>I have read and agree to all the Terms & Conditions of EToSM Technology.</span>
                </label>

                <label className="terms-check-item">
                  <input
                    type="checkbox"
                    checked={agreeOrderDetails}
                    onChange={(e) => setAgreeOrderDetails(e.target.checked)}
                  />
                  <span>I confirm that my shipping, billing, and contact details are accurate and authorize Razorpay payment.</span>
                </label>
              </div>
            </div>

            <div className="terms-modal-footer">
              <button
                type="button"
                className="terms-btn-cancel"
                onClick={() => setShowTermsModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="terms-btn-ok"
                disabled={!(agreeTerms && agreeOrderDetails)}
                onClick={() => {
                  setShowTermsModal(false);
                  proceedToRazorpayPayment();
                }}
              >
                Proceed to Pay
              </button>
            </div>
          </div>
        </div>
      )}

      {showLoginModal && (
        <div className="login-modal-overlay" onClick={() => setShowLoginModal(false)}>
          <div className="login-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420, width: '90%', background: '#fff0f6', border: '2px solid #ff8fb1', borderRadius: 12, padding: 20, textAlign: 'center' }}>
            <h3 style={{ marginTop: 0, color: '#d63384' }}>Please login to place an order</h3>
            <p style={{ color: '#6b7280' }}>You need to be signed in to complete checkout.</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
              <button onClick={() => { setShowLoginModal(false); navigate('/auth'); }} style={{ background: '#ff66a3', color: 'white', border: 'none', padding: '10px 14px', borderRadius: 8, cursor: 'pointer' }}>Login</button>
              <button onClick={() => setShowLoginModal(false)} style={{ background: 'transparent', border: '1px solid #ff8fb1', color: '#d63384', padding: '10px 14px', borderRadius: 8, cursor: 'pointer' }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Checkout;



