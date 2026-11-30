import React, { useState, useEffect, memo } from "react";
import { Link } from "react-router-dom";
import API_BASE_URL from "../apiConfig";
import { categoryToSlug } from "../utils/categorySlug";
import { cacheGet, cacheSet } from "../utils/dataCache";
import "./Footer.css";

const DEFAULT_FOOTER_CATEGORIES = [
  { _id: "battery-packs", name: "Battery Packs" },
  { _id: "electronics-components", name: "Electronics Components" },
  { _id: "amplifier", name: "Amplifier" },
  { _id: "bms", name: "Battery Management System" },
];

function Footer() {
  const [categories, setCategories] = useState(() => {
    const cached = cacheGet("all_categories_catalog");
    return Array.isArray(cached) && cached.length > 0
      ? cached
      : DEFAULT_FOOTER_CATEGORIES;
  });

  useEffect(() => {
    const cached = cacheGet("all_categories_catalog");
    if (Array.isArray(cached) && cached.length > 0) {
      setCategories(cached);
      return;
    }

    let isCancelled = false;
    fetch(`${API_BASE_URL}/categories`)
      .then((res) => res.json())
      .then((data) => {
        if (!isCancelled && Array.isArray(data) && data.length > 0) {
          setCategories(data);
          cacheSet("all_categories_catalog", data);
        }
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, []);

  return (
    <footer className="footer-site">
      <div className="footer-container">
        <div className="footer-column brand-col">
          <span className="footer-col-title">ETOSM TECHNOLOGY</span>
          <p className="footer-address">
            Indian Electronics Design &amp; Manufacturing<br />
            Power Electronics | BMS | Audio<br />
            Tamil Nadu, India
          </p>
        </div>

        <div className="footer-column">
          <span className="footer-col-title">QUICK LINKS</span>
          <ul className="footer-links">
            <li><Link to="/">Home</Link></li>
            <li><Link to="/about">About Us</Link></li>
            <li><Link to="/terms">Terms of Service</Link></li>
            <li><Link to="/privacy">Privacy Policy</Link></li>
            <li><Link to="/contact">Contact Us</Link></li>
          </ul>
        </div>

        <div className="footer-column">
          <span className="footer-col-title">PRODUCTS</span>
          <ul className="footer-links">
            {Array.isArray(categories) && categories.length > 0 ? (
              categories
                // Capital letters BATTERY PACKS commented out
                .filter(cat => (cat.name || "").trim() !== "BATTERY PACKS")
                .map(cat => (
                <li key={cat._id}>
                  <Link to={`/category/${categoryToSlug(cat.name)}`}>{cat.name}</Link>
                </li>
              ))
            ) : (
              <li>No categories added</li>
            )}
          </ul>
        </div>

        <div className="footer-column">
          <span className="footer-col-title">GET IN TOUCH</span>
          <p className="footer-contact-text">
            If you have any enquiries, please do not hesitate to contact us.<br /><br />
            Email: support@etosmtechnology.in<br />
            Phone: +91 88070 80216
          </p>
        </div>
      </div>

      <div className="footer-bottom">
        <p style={{ color: '#ffffff' }}>Copyright © 2026 EToSM Technology. All Rights Reserved.</p>
      </div>
    </footer>
  );
}

export default memo(Footer);
