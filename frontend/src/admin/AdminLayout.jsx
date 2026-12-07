import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import API_BASE_URL from "../apiConfig";
import { cacheGet, setCachedAdminProducts, getAdminSectionCache, setAdminSectionCache, clearAdminSectionCaches } from "../utils/dataCache";
import { recordUserLogout } from "../utils/authSession";
import {
  Menu,
  X,
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  MessageSquare,
  LogOut,
  ChevronDown,
  Star,
  Settings,
  FileText,
  CheckCircle2,
  Clock,
  FileCheck,
  BarChart3,
  RotateCcw,
  Printer,
  Receipt,
  Truck,
  AlertTriangle,
} from "lucide-react";
import "./AdminLayout.css";

const AdminLayout = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  // Sidebar defaults to closed on mobile (<=768px), open on desktop (>768px)
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth > 768;
    }
    return false;
  });
  const [expandedMenu, setExpandedMenu] = useState(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  // Automatically close sidebar on mobile when navigating routes
  useEffect(() => {
    if (window.innerWidth <= 768) {
      setSidebarOpen(false);
    }
  }, [location.pathname]);

  // Silently pre-warm admin dashboard & products cache for instant navigation
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    if (!cacheGet("admin_products_management")) {
      fetch(`${API_BASE_URL}/admin/products-stats`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (Array.isArray(data)) {
            setCachedAdminProducts(data);
          }
        })
        .catch(() => {});
    }

    if (!localStorage.getItem("admin_dashboard_cache")) {
      fetch(`${API_BASE_URL}/admin/dashboard-stats`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.stats) {
            try {
              localStorage.setItem(
                "admin_dashboard_cache",
                JSON.stringify({ data, timestamp: Date.now() })
              );
            } catch (e) {}
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("paid_invoices")) {
      fetch(`${API_BASE_URL}/admin/invoices/paid?sort=newest`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.invoices)) {
            setAdminSectionCache("paid_invoices", {
              items: data.invoices,
              stats: data.stats || null,
            });
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("pending_invoices")) {
      fetch(`${API_BASE_URL}/admin/invoices/pending?sort=dueDate_asc`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.invoices)) {
            setAdminSectionCache("pending_invoices", {
              items: data.invoices,
              stats: data.stats || null,
            });
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("quotations")) {
      fetch(`${API_BASE_URL}/admin/quotations?sort=newest`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.quotations)) {
            setAdminSectionCache("quotations", {
              items: data.quotations,
              stats: data.stats || null,
            });
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("credit_notes")) {
      fetch(`${API_BASE_URL}/admin/credit-notes`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.creditNotes)) {
            setAdminSectionCache("credit_notes", {
              items: data.creditNotes,
              stats: data.stats || null,
            });
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("billing_reports")) {
      fetch(`${API_BASE_URL}/admin/billing-reports?dateFilter=this_month`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.summary) {
            setAdminSectionCache("billing_reports", data);
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("orders")) {
      fetch(`${API_BASE_URL}/admin/orders`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.orders)) {
            const sortedOrders = [...data.orders].sort(
              (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
            );
            setAdminSectionCache("orders", { items: sortedOrders });
          }
        })
        .catch(() => {});
    }

    if (!getAdminSectionCache("customers")) {
      fetch(`${API_BASE_URL}/admin/customers`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.customers)) {
            setAdminSectionCache("customers", { items: data.customers });
          }
        })
        .catch(() => {});
    }
  }, []);

  // Handle ESC key to dismiss logout modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && showLogoutModal) {
        setShowLogoutModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showLogoutModal]);

  const handleNavigate = (path) => {
    navigate(path);
    if (window.innerWidth <= 768) {
      setSidebarOpen(false);
    }
  };

  const handleLogoutClick = () => {
    setShowLogoutModal(true);
  };

  const handleConfirmLogout = async () => {
    await recordUserLogout();
    localStorage.removeItem("admin_dashboard_cache");
    localStorage.removeItem("admin_products_management_cache");
    clearAdminSectionCaches();
    localStorage.removeItem("cart");
    window.location.href = "/";
  };

  const isActive = (path) => {
    if (!path) return false;
    if (path === "/admin/products") {
      return location.pathname === "/admin/products" || location.pathname === "/admin/remove-product";
    }
    if (path === "/admin/bestsellers") {
      return location.pathname === "/admin/bestsellers";
    }
    if (path === "/admin/create-invoice") {
      return location.pathname === "/admin/create-invoice" || location.pathname === "/admin/invoices";
    }
    if (path === "/admin/paid-invoices") {
      return location.pathname === "/admin/paid-invoices";
    }
    if (path === "/admin/pending-invoices") {
      return location.pathname === "/admin/pending-invoices";
    }
    if (path === "/admin/quotations") {
      return location.pathname === "/admin/quotations";
    }
    if (path === "/admin/billing-reports") {
      return location.pathname === "/admin/billing-reports";
    }
    if (path === "/admin/credit-notes") {
      return location.pathname === "/admin/credit-notes";
    }
    if (path === "/admin/shipping-labels") {
      return location.pathname === "/admin/shipping-labels";
    }
    if (path === "/admin/orders") {
      return location.pathname === "/admin/orders";
    }
    if (path === "/admin/customers") {
      return location.pathname === "/admin/customers";
    }
    if (path === "/admin/support") {
      return location.pathname === "/admin/support";
    }
    if (path === "/admin/reviews") {
      return location.pathname === "/admin/reviews";
    }
    if (path === "/admin/store-settings") {
      return location.pathname === "/admin/store-settings" || location.pathname === "/admin/shipping-settings";
    }
    if (path === "/admin/settings") {
      return location.pathname === "/admin/settings";
    }
    if (path === "/admin") {
      return location.pathname === "/admin";
    }
    return location.pathname === path;
  };

  const isParentActive = (item) => {
    if (!item.submenu) return isActive(item.path);
    return item.submenu.some((sub) => isActive(sub.path));
  };

  const toggleMenu = (menu) => {
    setExpandedMenu(expandedMenu === menu ? null : menu);
  };

  const storedAdminUser = (() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  })();
  const isTestAdmin =
    location.pathname.startsWith("/admintest") ||
    String(storedAdminUser?.email || "").toLowerCase() === "testadmin@etosm.in";
  const adminBase = isTestAdmin ? "/admintest" : "/admin";

  useEffect(() => {
    if (
      String(storedAdminUser?.email || "").toLowerCase() === "testadmin@etosm.in" &&
      location.pathname.startsWith("/admin") &&
      !location.pathname.startsWith("/admintest")
    ) {
      navigate("/admintest", { replace: true });
    }
  }, [location.pathname, storedAdminUser?.email, navigate]);

  const menuItems = [
    {
      title: "Dashboard",
      icon: LayoutDashboard,
      path: `${adminBase}`,
      submenu: null,
    },
    {
      title: "Products",
      icon: Package,
      submenu: [
        { title: "Product Management", path: `${adminBase}/products` },
        { title: "Offline Products", path: `${adminBase}/offline-products` },
        { title: "Add Product", path: `${adminBase}/add-product` },
        { title: "Add Category", path: `${adminBase}/add-category` },
        { title: "Bestsellers", path: `${adminBase}/bestsellers` },
      ],
    },
    {
      title: "Invoices & Billing",
      icon: Receipt,
      submenu: [
        { title: "Create Invoice", path: `${adminBase}/create-invoice` },
        { title: "Paid Invoices", path: `${adminBase}/paid-invoices` },
        { title: "Pending Invoices", path: `${adminBase}/pending-invoices` },
        { title: "Quotation Management", path: `${adminBase}/quotations` },
        { title: "Credit Notes", path: `${adminBase}/credit-notes` },
        { title: "Billing Reports", path: `${adminBase}/billing-reports` },
      ],
    },
    {
      title: "Orders & Shipping",
      icon: Truck,
      submenu: [
        { title: "Orders Management", path: `${adminBase}/orders` },
        { title: "Shipping Labels", path: `${adminBase}/shipping-labels` },
        { title: "Store Settings", path: `${adminBase}/store-settings` },
      ],
    },
    {
      title: "Customer Management",
      icon: Users,
      path: `${adminBase}/customers`,
      submenu: null,
    },
    {
      title: "Support & Reviews",
      icon: MessageSquare,
      submenu: [
        { title: "Customer Support", path: `${adminBase}/support` },
        { title: "Product Reviews", path: `${adminBase}/reviews` },
      ],
    },
    {
      title: "Settings",
      icon: Settings,
      path: `${adminBase}/settings`,
      submenu: null,
    },
  ];

  // Automatically expand the submenu containing the active route
  useEffect(() => {
    const parent = menuItems.find(
      (item) => item.submenu && item.submenu.some((sub) => isActive(sub.path))
    );
    if (parent) {
      setExpandedMenu(parent.title);
    }
  }, [location.pathname]);

  return (
    <div className="admin-layout" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      {/* Sidebar */}
      <aside className={`admin-sidebar ${sidebarOpen ? "open" : "closed"}`}>
        <div className="sidebar-header">
          {sidebarOpen && (
            <div className="logo-section">
              <img
                src="/logo1.png"
                alt="Logo"
                className="sidebar-logo"
                onClick={() => handleNavigate("/")}
                style={{ cursor: 'pointer', height: '40px' }}
              />
            </div>
          )}
          <button
            className="toggle-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            title={sidebarOpen ? "Collapse Menu" : "Extend Menu"}
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        <nav className="sidebar-nav">
          {menuItems.map((item, index) => (
            <div key={index}>
              {item.submenu ? (
                <>
                  <button
                    className={`nav-item submenu-toggle ${
                      expandedMenu === item.title ? "expanded" : ""
                    } ${isParentActive(item) ? "has-active-child" : ""}`}
                    onClick={() => {
                      if (!sidebarOpen) {
                        setSidebarOpen(true);
                        setExpandedMenu(item.title);
                      } else {
                        toggleMenu(item.title);
                      }
                    }}
                    title={item.title}
                  >
                    <item.icon size={20} />
                    {sidebarOpen && (
                      <>
                        <span className="nav-text">{item.title}</span>
                        <ChevronDown size={16} className="chevron-icon" />
                      </>
                    )}
                  </button>
                  {expandedMenu === item.title && sidebarOpen && (
                    <div className="submenu">
                      {item.submenu.map((subitem, subindex) => (
                        <button
                          key={subindex}
                          className={`nav-subitem ${isActive(subitem.path) ? "active" : ""}`}
                          onClick={() => handleNavigate(subitem.path)}
                        >
                          <span>{subitem.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <button
                  className={`nav-item ${isActive(item.path) ? "active" : ""}`}
                  onClick={() => handleNavigate(item.path)}
                  title={item.title}
                >
                  <item.icon size={20} />
                  {sidebarOpen && <span className="nav-text">{item.title}</span>}
                </button>
              )}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="logout-btn" onClick={handleLogoutClick} title="Logout">
            <LogOut size={20} />
            {sidebarOpen && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Topbar (Visible on <= 768px screens) */}
      <header className="admin-mobile-topbar">
        <div className="admin-mobile-brand" onClick={() => handleNavigate("/admin/create-invoice")}>
          <span className="admin-mobile-brand-name">
            ET<span style={{ color: "#e3000f" }}>O</span>SM
          </span>
          <span className="admin-mobile-brand-pill">Admin</span>
        </div>
        <button
          className="admin-mobile-menu-btn"
          onClick={() => setSidebarOpen((prev) => !prev)}
          aria-label={sidebarOpen ? "Close Admin Menu" : "Open Admin Menu"}
        >
          {sidebarOpen ? <X size={20} color="#0f172a" /> : <Menu size={20} color="#0f172a" />}
        </button>
      </header>

      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)}></div>
      )}

      {/* Main Content */}
      <main className={`admin-main ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}>
        <div className="admin-content">{children}</div>
      </main>

      {/* ⚠️ CENTERED LOGOUT CONFIRMATION WARNING MODAL */}
      {showLogoutModal && (
        <div 
          className="admin-logout-modal-overlay" 
          onClick={() => setShowLogoutModal(false)}
        >
          <div 
            className="admin-logout-modal-card" 
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-title"
          >
            <div className="admin-logout-icon-wrap">
              <AlertTriangle size={32} strokeWidth={2.2} />
            </div>

            <h3 id="logout-title" className="admin-logout-modal-title">
              Sign Out of Admin Portal?
            </h3>
            
            <p className="admin-logout-modal-desc">
              Are you sure you want to log out? Any unsaved edits will be discarded and you will need to sign in again to access admin controls.
            </p>

            <div className="admin-logout-modal-actions">
              <button 
                type="button" 
                className="admin-logout-btn-cancel" 
                onClick={() => setShowLogoutModal(false)}
              >
                Cancel
              </button>
              <button 
                type="button" 
                className="admin-logout-btn-confirm" 
                onClick={handleConfirmLogout}
              >
                <LogOut size={16} />
                <span>Yes, Logout</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminLayout;
