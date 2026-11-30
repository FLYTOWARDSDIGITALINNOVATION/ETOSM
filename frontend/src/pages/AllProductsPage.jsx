import React, { useState, useEffect, useMemo } from "react";
import { useLocation, Link } from "react-router-dom";
import {
  Search,
  Box,
  LayoutGrid,
  BatteryCharging,
  Cpu,
  Layers,
  Volume2,
  ShieldCheck,
  Zap,
  Package,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X
} from "lucide-react";
import Header from "../components/Header";
import Footer from "../components/Footer";
import ProductCard from "../components/ProductCard";
import API_BASE_URL from "../apiConfig";
import { cacheGet, cacheSet } from "../utils/dataCache";
import { applyPageSeoHead, removeSeoJsonLd } from "../utils/seoHead";
import "./AllProductsPage.css";

// Curated Category list matching the reference image layout
const BASE_CATEGORIES = [
  { key: "All", name: "All Categories", icon: LayoutGrid },
  { key: "Battery Packs", name: "Battery Packs", icon: BatteryCharging },
  { key: "BMS", name: "BMS", icon: ShieldCheck },
  { key: "Amplifier", name: "Amplifier", icon: Volume2 },
  { key: "Electronics Components", name: "Electronics Components", icon: Layers }
];

const normalizeCat = (str) =>
  String(str || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "")
    .replace(/s$/, ""); // normalize plural "components" vs "component"

const getCategoryIcon = (catName) => {
  const name = String(catName || "").toLowerCase();
  if (name.includes("all")) return LayoutGrid;
  if (name.includes("pack") || name.includes("cell") || name.includes("battery")) return BatteryCharging;
  if (name.includes("bms") || name.includes("management system") || name.includes("protection")) return ShieldCheck;
  if (name.includes("component") || name.includes("pcb")) return Layers;
  if (name.includes("amp") || name.includes("audio") || name.includes("sound")) return Volume2;
  if (name.includes("power") || name.includes("smps") || name.includes("supply")) return Zap;
  return Package;
};

const ITEMS_PER_PAGE = 20;

const AllProductsPage = () => {
  const [products, setProducts] = useState(() => cacheGet("all_products_catalog") || []);
  const [categories, setCategories] = useState(() => cacheGet("all_categories_catalog") || []);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("default");
  const [currentPage, setCurrentPage] = useState(1);
  const location = useLocation();

  useEffect(() => {
    applyPageSeoHead({
      title: "Electronic Components for Various Applications | EToSM",
      description:
        "Explore electronic components for various applications at EToSM Technology, including power supplies, lithium batteries, BMS modules and electronic products.",
      keywords: "electronic components for various applications",
      canonicalUrl: "https://etosmtechnology.in/all-products",
      googleSiteVerification: "pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY",
      ogType: "website",
      siteName: "EToSM Technology",
      ogUpdatedTime: "2026-11-28T11:09:58+05:30",
      twitterTitle: "Electronic Components for Various Applications | EToSM",
      collectionPageName: "ETOSM Technology Products",
      pageType: "CollectionPage",
      organizationType: "ElectronicsStore",
      placeId: "https://etosmtechnology.in/#place",
      locationId: "https://etosmtechnology.in/#place",
      webpageUrl: "https://etosmtechnology.in/all-products/",
    });

    return () => {
      removeSeoJsonLd();
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const catParam = params.get("category");
    if (catParam) setSelectedCategory(catParam);
    const subcatParam = params.get("subcategory");
    if (subcatParam) setSelectedSubcategory(subcatParam);
    const searchParam = params.get("search");
    if (searchParam) setSearchTerm(searchParam);

    fetchData();
  }, [location.search]);

  const fetchData = async () => {
    try {
      const [prodRes, catRes] = await Promise.all([
        fetch(`${API_BASE_URL}/products/all`),
        fetch(`${API_BASE_URL}/categories`)
      ]);
      const prodData = await prodRes.json();
      const catData = await catRes.json();

      if (Array.isArray(prodData)) {
        setProducts(prodData);
        cacheSet("all_products_catalog", prodData);
      }
      if (Array.isArray(catData)) {
        setCategories(catData);
        cacheSet("all_categories_catalog", catData);
      }
    } catch (err) {
      console.error("Failed to load catalog products:", err);
    }
  };

  // Merge static base categories with any dynamic categories fetched from DB without duplicates
  const displayCategories = useMemo(() => {
    const list = [...BASE_CATEGORIES];
    if (Array.isArray(categories)) {
      categories.forEach((cat) => {
        const catName = cat?.name || String(cat);
        if (!catName || catName === "BATTERY PACKS" || catName === "BMS Solutions" || catName.toLowerCase() === "battery management system" || catName.toLowerCase() === "bms") return; // ignore duplicates/unwanted
        const norm = normalizeCat(catName);
        const alreadyExists = list.some(
          (b) => normalizeCat(b.name) === norm || normalizeCat(b.key) === norm
        );
        if (!alreadyExists) {
          list.push({
            key: catName,
            name: catName,
            icon: getCategoryIcon(catName)
          });
        }
      });
    }
    return list;
  }, [categories]);

  // Filtering (All Products Catalog shows all store products, including items hidden from Home)
  const filteredProducts = products.filter((product) => {
    // Category match
    const normSelected = normalizeCat(selectedCategory);
    const prodCatNorm = normalizeCat(product.category);
    const prodSubNorm = normalizeCat(product.subcategory);

    const isBmsFilter = normSelected === "bms" || normSelected.includes("batterymanagementsystem");
    const isBmsProd = prodCatNorm.includes("bms") || prodCatNorm.includes("batterymanagementsystem") || prodSubNorm.includes("bms") || prodSubNorm.includes("batterymanagementsystem");

    const matchesCategory =
      selectedCategory === "All" ||
      (isBmsFilter && isBmsProd) ||
      (product.category && product.category.toLowerCase() === selectedCategory.toLowerCase()) ||
      (product.subcategory && product.subcategory.toLowerCase() === selectedCategory.toLowerCase()) ||
      (prodCatNorm && normSelected && (prodCatNorm === normSelected || prodCatNorm.includes(normSelected) || normSelected.includes(prodCatNorm))) ||
      (prodSubNorm && normSelected && (prodSubNorm === normSelected || prodSubNorm.includes(normSelected)));

    if (!matchesCategory) return false;

    // Subcategory match
    if (selectedSubcategory) {
      const normSelectedSub = selectedSubcategory.toLowerCase().replace(/[^a-z0-9]/g, "");
      const normProdSub = (product.subcategory || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const normProdName = (product.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");

      let matchesSubcategory = false;
      if (normSelectedSub.includes("lithiumion") || normSelectedSub.includes("lithium")) {
        matchesSubcategory =
          normProdSub.includes("lithiumion") ||
          normProdName.includes("lithiumion") ||
          normProdName.includes("liion") ||
          (normProdName.includes("lithium") && !normProdSub.includes("lifepo4") && !normProdSub.includes("accessori") && !normProdName.includes("holder"));
      } else if (normSelectedSub.includes("lifepo4") || normSelectedSub.includes("lfp")) {
        matchesSubcategory =
          normProdSub.includes("lifepo4") ||
          normProdSub.includes("lfp") ||
          normProdName.includes("lifepo4") ||
          normProdName.includes("lfp");
      } else if (normSelectedSub.includes("accessori")) {
        matchesSubcategory =
          normProdSub.includes("accessori") ||
          normProdName.includes("holder") ||
          normProdName.includes("balancer");
      } else {
        matchesSubcategory =
          normProdSub === normSelectedSub ||
          normProdSub.includes(normSelectedSub) ||
          normSelectedSub.includes(normProdSub);
      }
      if (!matchesSubcategory) return false;
    }

    if (!searchTerm) {
      return true;
    }

    const cleanTerm = searchTerm.toLowerCase().trim();
    const cleanTermNorm = cleanTerm.replace(/[-_]+/g, " ").replace(/\s+/g, " ");
    const cleanTermNoPunct = cleanTerm.replace(/[^a-z0-9]/g, "");
    const skuDigits = cleanTerm.replace(/[^0-9]/g, "");
    const skuOnlyTerm = cleanTerm.replace(/^(sku|item|code)[\s:\-_#]*/i, "").trim();

    const prodNameNorm = (product.name || "").toLowerCase().replace(/[-_]+/g, " ");
    const prodNameNoPunct = (product.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    const prodSubcatNorm = (product.subcategory || "").toLowerCase().replace(/[-_]+/g, " ");
    const prodSubcatNoPunct = (product.subcategory || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    const prodCatNorm2 = (product.category || "").toLowerCase().replace(/[-_]+/g, " ");
    const prodCatNoPunct2 = (product.category || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    const nameMatch =
      product.name?.toLowerCase().includes(cleanTerm) ||
      prodNameNorm.includes(cleanTermNorm) ||
      (cleanTermNoPunct.length >= 3 && prodNameNoPunct.includes(cleanTermNoPunct));

    const catMatch =
      product.category?.toLowerCase().includes(cleanTerm) ||
      prodCatNorm2.includes(cleanTermNorm) ||
      (cleanTermNoPunct.length >= 3 && prodCatNoPunct2.includes(cleanTermNoPunct));

    const subcatMatch =
      product.subcategory?.toLowerCase().includes(cleanTerm) ||
      prodSubcatNorm.includes(cleanTermNorm) ||
      (cleanTermNoPunct.length >= 3 && prodSubcatNoPunct.includes(cleanTermNoPunct));

    let skuMatch = false;
    if (product.sku != null && product.sku !== "") {
      const pSkuStr = String(product.sku).toLowerCase().trim();
      const digitsInSku = pSkuStr.replace(/[^0-9]/g, "");
      skuMatch = (
        pSkuStr === cleanTerm ||
        pSkuStr.includes(cleanTerm) ||
        cleanTerm.includes(pSkuStr) ||
        (skuOnlyTerm && (pSkuStr === skuOnlyTerm || pSkuStr.includes(skuOnlyTerm) || skuOnlyTerm.includes(pSkuStr))) ||
        (skuDigits && digitsInSku && (digitsInSku === skuDigits || digitsInSku.includes(skuDigits))) ||
        `sku: ${pSkuStr}`.includes(cleanTerm) ||
        `sku ${pSkuStr}`.includes(cleanTerm)
      );
    }

    return skuMatch || nameMatch || catMatch || subcatMatch;
  });

  // Sorting
  const sortedProducts = [...filteredProducts].sort((a, b) => {
    if (sortBy === "price-low") return (a.price || 0) - (b.price || 0);
    if (sortBy === "price-high") return (b.price || 0) - (a.price || 0);
    if (sortBy === "name") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "rating") return (b.averageRating || 0) - (a.averageRating || 0);
    return 0;
  });

  // Reset to page 1 when filters/search/sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, selectedSubcategory, searchTerm, sortBy]);

  const totalProductsCount = sortedProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalProductsCount / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + ITEMS_PER_PAGE, totalProductsCount);
  const paginatedProducts = sortedProducts.slice(startIndex, endIndex);

  const handlePageChange = (pageNum) => {
    const clamped = Math.max(1, Math.min(totalPages, pageNum));
    setCurrentPage(clamped);
    const toolbarEl = document.querySelector(".catalog-toolbar-wrap");
    if (toolbarEl) {
      const top = toolbarEl.getBoundingClientRect().top + window.scrollY - 90;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="all-products-page">
      <Header />

      {/* =========================================================
          SECTION 1: HERO BANNER (MATCHING REFERENCE IMAGE)
          ========================================================= */}
      <section className="catalog-hero-section">
        <div className="catalog-hero-container">
          <div className="catalog-hero-content">
            <span className="catalog-hero-eyebrow">OUR PRODUCTS</span>
            <h1 className="catalog-hero-title">All Products Catalog</h1>
            <p className="catalog-hero-subtitle">
              Explore our range of power supplies, battery packs, BMS solutions, audio modules, and electronic components. Find reliable products designed to meet your project requirements.
            </p>
          </div>

          <div className="catalog-hero-visual">
            <div className="catalog-hero-image-wrap">
              <img
                src="/catalog-hardware-hd-cutout.png"
                alt="EToSM Electronic Hardware & Battery Packs"
                className="catalog-hero-components-img"
              />
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================
          SECTION 2: FLOATING FILTER & CONTROL BAR (PILL CONTAINER)
          ========================================================= */}
      <div className="catalog-controls-outer">
        <div className="catalog-floating-bar">
          {/* 1. Search Box */}
          <div className="cat-search-wrap">
            <Search size={20} className="cat-search-icon" />
            <input
              type="text"
              placeholder="Search for products..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button className="cat-search-clear-btn" onClick={() => setSearchTerm("")} title="Clear search">
                <X size={16} />
              </button>
            )}
          </div>

          {/* 2. Category Icon Buttons (Icon Circle Above, Text Below) */}
          <div className="cat-icon-pills-row">
            {displayCategories.map((cat) => {
              const IconComp = cat.icon;
              const isBmsCat = cat.key.toLowerCase() === "bms" || cat.key.toLowerCase() === "battery management system";
              const isBmsSelected = selectedCategory.toLowerCase() === "bms" || selectedCategory.toLowerCase() === "battery management system";
              const isActive = isBmsCat ? isBmsSelected : selectedCategory.toLowerCase() === cat.key.toLowerCase();
              return (
                <button
                  key={cat.key}
                  className={`cat-pill-btn ${isActive ? "active" : ""}`}
                  onClick={() => {
                    setSelectedCategory(cat.key);
                    setSelectedSubcategory("");
                  }}
                  title={cat.name}
                >
                  <div className="cat-pill-circle">
                    <IconComp size={18} />
                  </div>
                  <span className="cat-pill-label">
                    {cat.name.toLowerCase() === "bms" || cat.name.toLowerCase() === "battery management system" ? (
                      "BMS"
                    ) : cat.name.toLowerCase() === "electronics components" ? (
                      <>
                        <span className="pill-line">Electronics</span>
                        <span className="pill-line">Components</span>
                      </>
                    ) : (
                      cat.name
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 3. Sort By Selector */}
          <div className="cat-sort-wrap">
            <label className="cat-sort-label">Sort By:</label>
            <div className="cat-select-box">
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="default">Featured</option>
                <option value="price-low">Price: Low to High</option>
                <option value="price-high">Price: High to Low</option>
                <option value="name">Name (A-Z)</option>
              </select>
              <ChevronDown size={14} className="cat-select-chevron" />
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================
          SECTION 3: TOOLBAR (COUNT & VIEW MODE TOGGLE)
          ========================================================= */}
      <div className="catalog-toolbar-wrap">
        <div className="catalog-results-counter">
          {totalProductsCount > 0 ? (
            <span>
              Showing <strong className="highlight-count">{startIndex + 1}–{endIndex}</strong> of{" "}
              <strong className="highlight-count">{totalProductsCount}</strong> products
            </span>
          ) : (
            <span>Showing <strong className="highlight-count">0</strong> products</span>
          )}
          {selectedCategory !== "All" && (
            <span className="cat-active-chip">
              {selectedCategory}
              <button
                onClick={() => {
                  setSelectedCategory("All");
                  setSelectedSubcategory("");
                }}
                title="Clear filter"
              >
                <X size={12} />
              </button>
            </span>
          )}
          {selectedSubcategory && (
            <span className="cat-active-chip subcat-chip">
              {selectedSubcategory}
              <button onClick={() => setSelectedSubcategory("")} title="Clear subcategory filter">
                <X size={12} />
              </button>
            </span>
          )}
          {searchTerm && (
            <span className="cat-active-chip search-chip">
              "{searchTerm}"
              <button onClick={() => setSearchTerm("")} title="Clear search">
                <X size={12} />
              </button>
            </span>
          )}
        </div>
      </div>

      {/* =========================================================
          SECTION 4: PRODUCT CARDS LISTING (GRID)
          ========================================================= */}
      <main className="catalog-content-container">
        {sortedProducts.length === 0 ? (
          <div className="catalog-empty-box">
            <Box size={52} className="empty-box-icon" />
            <h3>No products found</h3>
            <p>Try searching for a different keyword or reset the category filters.</p>
            <button
              className="cat-reset-btn"
              onClick={() => {
                setSelectedCategory("All");
                setSelectedSubcategory("");
                setSearchTerm("");
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            <div className="catalog-products-grid">
              {paginatedProducts.map((product, idx) => (
                <ProductCard
                  key={product._id || idx}
                  product={product}
                  variant="catalog"
                  index={idx}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <nav className="catalog-pagination" aria-label="All products pagination">
                <button
                  type="button"
                  className="catalog-page-btn catalog-page-nav"
                  onClick={() => handlePageChange(safePage - 1)}
                  disabled={safePage === 1}
                >
                  <ChevronLeft size={16} />
                  <span>Prev</span>
                </button>

                <div className="catalog-page-numbers">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                    const rangeStart = (pageNum - 1) * ITEMS_PER_PAGE + 1;
                    const rangeEnd = Math.min(pageNum * ITEMS_PER_PAGE, totalProductsCount);
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        className={`catalog-page-btn ${safePage === pageNum ? "active" : ""}`}
                        onClick={() => handlePageChange(pageNum)}
                        title={`Page ${pageNum}: Products ${rangeStart}–${rangeEnd}`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="catalog-page-btn catalog-page-nav"
                  onClick={() => handlePageChange(safePage + 1)}
                  disabled={safePage === totalPages}
                >
                  <span>Next</span>
                  <ChevronRight size={16} />
                </button>
              </nav>
            )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default AllProductsPage;
