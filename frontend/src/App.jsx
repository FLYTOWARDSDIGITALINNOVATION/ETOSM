import { useEffect } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { WishlistProvider } from "./context/WishlistContext";
import { CartProvider } from "./context/CartContext";
import FloatingChat from "./components/FloatingChat";

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

import CategoryProducts from "./pages/CategoryProducts";
import SubcategoryProductsPage from "./pages/SubcategoryProductsPage";
import EditProductPage from "./admin/EditProductPage";

import HomePage from "./pages/HomePage";
import WishlistPage from "./pages/WishlistPage";
import CartPage from "./pages/CartPage";
import ProductDetailPage from "./pages/ProductDetailPage";
import Checkout from "./pages/Checkout";
import OrderSuccess from "./pages/OrderSuccess"; // ✅ Import Success Page
import AuthPage from "./pages/AuthPage";         // ✅ Import Login/Signup Page
import ForgotPasswordPage from "./pages/ForgotPasswordPage"; // ✅ Import Forgot Password
import ResetPasswordPage from "./pages/ResetPasswordPage"; // ✅ Import Reset Password
import AdminDashboard from "./admin/AdminDashboard"; // ✅ Import Admin Dashboard
import AddCategory from "./admin/AddCategory";
import AddProduct from "./admin/AddProduct";
import AdminBestsellersPage from "./admin/AdminBestsellersPage";
import ProductManagementPage from "./admin/ProductManagementPage";
import OfflineProductsPage from "./admin/OfflineProductsPage";
import RemoveProductPage from "./admin/ProductManagementPage";
import CreateInvoicePage from "./admin/CreateInvoicePage";
import PaidInvoicesPage from "./admin/PaidInvoicesPage";
import PendingInvoicesPage from "./admin/PendingInvoicesPage";
import QuotationManagementPage from "./admin/QuotationManagementPage";
import BillingReportsPage from "./admin/BillingReportsPage";
import CreditNotesPage from "./admin/CreditNotesPage";
import ShippingLabelsPage from "./admin/ShippingLabelsPage";
import AdminOrdersPage from "./admin/AdminOrdersPage";
import AdminCustomersPage from "./admin/AdminCustomersPage"; // ✅ Import Admin Customers
import AdminSupportPage from "./admin/AdminSupportPage"; // ✅ Import Admin Support
import AdminReviewsPage from "./admin/AdminReviewsPage";
import AdminSettings from "./admin/AdminSettings"; // ✅ Import Admin Settings
import AdminShippingSettings from "./admin/AdminShippingSettings";
import OrdersPage from "./pages/OrdersPage"; // ✅ Import Orders Page
import CustomerService from "./pages/CustomerService"; // ✅ Import Customer Service Page
import Profile from "./pages/Profile";
import AboutPage from "./pages/AboutPage";
import Contact from "./pages/Contact";
import TermsOfService from "./pages/TermsOfService";
import PrivacyPolicy from "./pages/PrivacyPolicy";

import AllProductsPage from "./pages/AllProductsPage";
import { prewarmAppCache } from "./utils/dataCache";
import API_BASE_URL from "./apiConfig";

function AllProductsRoute() {
  const location = useLocation();
  if (location.pathname === "/all-products/") {
    return <Navigate to={`/all-products${location.search || ""}`} replace />;
  }
  return <AllProductsPage />;
}

function App() {
  useEffect(() => {
    prewarmAppCache(API_BASE_URL);
  }, []);

  return (
    <WishlistProvider>
      <CartProvider>
        <Router>
          <ScrollToTop />
          <FloatingChat />
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/login" element={<Navigate to="/auth" replace />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/home" element={<Navigate to="/" replace />} />
            <Route path="/all-products" element={<AllProductsRoute />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/wishlist" element={<WishlistPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/order-success" element={<OrderSuccess />} />
            <Route path="/product/:id" element={<ProductDetailPage />} />
            <Route path="/shop/4s-2a-active-balancer-91" element={<Navigate to="/product/4s-2a-active-balancer-lifepo4" replace />} />
            <Route path="/shop/mbr30100pt-30a-100v-schottky-diode-to-247ad-86" element={<Navigate to="/all-products" replace />} />
            <Route path="/hi/shop/10-ohm-1w-smd-resistor-2512-1-percent-41" element={<Navigate to="/all-products" replace />} />
            <Route path="/hi/shop/bluetooth-audio-receiver-tamil-nadu-4" element={<Navigate to="/all-products" replace />} />
            <Route path="/shop/bluetooth-audio-receiver-tamil-nadu-4/document/77" element={<Navigate to="/all-products" replace />} />
            <Route path="/shop/37v-26ah-et-li-on-372600-37v-2600mah-li-ion-18650-rechargeable-battery-with-2-pin-jst-xh-254mm-connector-144/document/88" element={<Navigate to="/all-products" replace />} />
            <Route path="/shop/audio-10/100k-stereo-volume-potentiometer-tamil-nadu-45" element={<Navigate to="/all-products" replace />} />
            <Route path="/category/bms-products" element={<Navigate to="/category/battery-management-system" replace />} />
            <Route path="/category/bms" element={<Navigate to="/category/battery-management-system" replace />} />
            <Route path="/category/:category" element={<CategoryProducts />} />
            <Route path="/category/:category/:subcategory" element={<SubcategoryProductsPage />} />
            <Route path="/battery-packs-products" element={<Navigate to="/category/battery-packs-products" replace />} />
            <Route path="/battery-packs" element={<Navigate to="/category/battery-packs-products" replace />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/customer-service" element={<CustomerService />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />

            {/* Admin */}
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="/admin/products" element={<ProductManagementPage />} />
            <Route path="/admin/offline-products" element={<OfflineProductsPage />} />
            <Route path="/admin/bestsellers" element={<AdminBestsellersPage />} />
            <Route path="/admin/create-invoice" element={<CreateInvoicePage />} />
            <Route path="/admin/invoices" element={<CreateInvoicePage />} />
            <Route path="/admin/paid-invoices" element={<PaidInvoicesPage />} />
            <Route path="/admin/pending-invoices" element={<PendingInvoicesPage />} />
            <Route path="/admin/quotations" element={<QuotationManagementPage />} />
            <Route path="/admin/add-category" element={<AddCategory />} />
            <Route path="/admin/add-product" element={<AddProduct />} />
            <Route path="/admin/remove-product" element={<ProductManagementPage />} />
            <Route path="/admin/edit-product/:id" element={<EditProductPage />} />
            <Route path="/admin/orders" element={<AdminOrdersPage />} />
            <Route path="/admin/customers" element={<AdminCustomersPage />} />
            <Route path="/admin/billing-reports" element={<BillingReportsPage />} />
            <Route path="/admin/credit-notes" element={<CreditNotesPage />} />
            <Route path="/admin/shipping-labels" element={<ShippingLabelsPage />} />
            <Route path="/admin/store-settings" element={<AdminShippingSettings />} />
            <Route path="/admin/shipping-settings" element={<AdminShippingSettings />} />
            <Route path="/admin/support" element={<AdminSupportPage />} />
            <Route path="/admin/reviews" element={<AdminReviewsPage />} />
            <Route path="/admin/settings" element={<AdminSettings />} />

            {/* Test Admin (/admintest - uses 'test' DB) */}
            <Route path="/admintest" element={<AdminDashboard />} />
            <Route path="/admintest/products" element={<ProductManagementPage />} />
            <Route path="/admintest/offline-products" element={<OfflineProductsPage />} />
            <Route path="/admintest/bestsellers" element={<AdminBestsellersPage />} />
            <Route path="/admintest/create-invoice" element={<CreateInvoicePage />} />
            <Route path="/admintest/invoices" element={<CreateInvoicePage />} />
            <Route path="/admintest/paid-invoices" element={<PaidInvoicesPage />} />
            <Route path="/admintest/pending-invoices" element={<PendingInvoicesPage />} />
            <Route path="/admintest/quotations" element={<QuotationManagementPage />} />
            <Route path="/admintest/add-category" element={<AddCategory />} />
            <Route path="/admintest/add-product" element={<AddProduct />} />
            <Route path="/admintest/remove-product" element={<ProductManagementPage />} />
            <Route path="/admintest/edit-product/:id" element={<EditProductPage />} />
            <Route path="/admintest/orders" element={<AdminOrdersPage />} />
            <Route path="/admintest/customers" element={<AdminCustomersPage />} />
            <Route path="/admintest/billing-reports" element={<BillingReportsPage />} />
            <Route path="/admintest/credit-notes" element={<CreditNotesPage />} />
            <Route path="/admintest/shipping-labels" element={<ShippingLabelsPage />} />
            <Route path="/admintest/store-settings" element={<AdminShippingSettings />} />
            <Route path="/admintest/shipping-settings" element={<AdminShippingSettings />} />
            <Route path="/admintest/support" element={<AdminSupportPage />} />
            <Route path="/admintest/reviews" element={<AdminReviewsPage />} />
            <Route path="/admintest/settings" element={<AdminSettings />} />
          </Routes>
        </Router>
      </CartProvider>
    </WishlistProvider>
  );
}


export default App;