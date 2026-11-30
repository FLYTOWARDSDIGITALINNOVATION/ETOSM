export const ETOSM_MAP_URL =
  "https://www.google.com/maps/search/?api=1&query=ETOSM+Technology%2C+2%2F167%2C+Ramapuram%2C+Tiruchengode%2C+Tamil+Nadu+637202";

const JSON_LD_SCRIPT_ID = "category-schema-jsonld";

function upsertMetaTag(attrName, attrValue, content) {
  let el = document.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/**
 * Updates document <head> SEO meta tags, canonical link, and Schema.org JSON-LD.
 */
export function applyPageSeoHead({
  title,
  description,
  keywords,
  canonicalUrl,
  googleSiteVerification,
  ogUpdatedTime,
  twitterTitle,
  collectionPageName,
  siteName = "EToSM Technology",
  ogType = "article",
  pageType = "CollectionPage",
  organizationType = "ElectronicsStore",
  organizationName = "ETOSM Technology",
  openingHours = ["Monday,Tuesday,Wednesday,Thursday,Friday,Saturday 09:00-18:00"],
  searchActionTarget,
  placeId,
  locationId,
  webpageUrl,
  primaryImageUrl,
  datePublished,
  dateModified,
}) {
  const normalizedCanonical = canonicalUrl.replace(/\/+$/, "");
  document.title = title;

  document.querySelector('meta[name="title"]')?.remove();
  upsertMetaTag("name", "description", description);
  if (keywords) {
    upsertMetaTag("name", "keywords", keywords);
  }
  upsertMetaTag(
    "name",
    "robots",
    "follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large"
  );

  let canonicalEl = document.querySelector('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement("link");
    canonicalEl.rel = "canonical";
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.href = canonicalUrl;

  if (googleSiteVerification) {
    upsertMetaTag("name", "google-site-verification", googleSiteVerification);
  }

  upsertMetaTag("property", "og:locale", "en_US");
  upsertMetaTag("property", "og:type", ogType);
  upsertMetaTag("property", "og:title", title);
  upsertMetaTag("property", "og:description", description);
  upsertMetaTag("property", "og:url", canonicalUrl);
  upsertMetaTag("property", "og:site_name", siteName);
  if (ogUpdatedTime) {
    upsertMetaTag("property", "og:updated_time", ogUpdatedTime);
  }

  upsertMetaTag("name", "twitter:card", "summary_large_image");
  upsertMetaTag("name", "twitter:title", twitterTitle || title);
  upsertMetaTag("name", "twitter:description", description);
  upsertMetaTag("name", "twitter:url", canonicalUrl);

  const resolvedPlaceId = placeId || `${normalizedCanonical}/#place`;
  const resolvedLocationId = locationId || resolvedPlaceId;
  const resolvedPrimaryImageId = primaryImageUrl
    ? `${normalizedCanonical}/#primaryImage`
    : null;

  const graphNodes = [
    {
      "@type": "Place",
      "@id": resolvedPlaceId,
      hasMap: ETOSM_MAP_URL,
      address: {
        "@type": "PostalAddress",
        streetAddress: "2/167, Merkukadu",
        addressLocality: "Ramapuram",
        addressRegion: "Tiruchengodu, Namakkal, TamilNadu",
        postalCode: "637202",
        addressCountry: "IN",
      },
    },
    {
      "@type": organizationType,
      "@id": "https://etosmtechnology.in/#organization",
      name: organizationName,
      url: "https://etosmtechnology.in/",
      email: "support@etosmtechnology.in",
      address: {
        "@type": "PostalAddress",
        streetAddress: "2/167, Merkukadu",
        addressLocality: "Ramapuram",
        addressRegion: "Tiruchengodu, Namakkal, TamilNadu",
        postalCode: "637202",
        addressCountry: "IN",
      },
      logo: {
        "@type": "ImageObject",
        url: "https://etosmtechnology.in/logo1.png",
      },
      priceRange: "$$$$",
      openingHours,
      location: {
        "@id": resolvedLocationId,
      },
      image: {
        "@type": "ImageObject",
        url: "https://etosmtechnology.in/logo1.png",
      },
      telephone: "+91-8807080216",
    },
    {
      "@type": "WebSite",
      "@id": "https://etosmtechnology.in/#website",
      url: "https://etosmtechnology.in/",
      name: "ETOSM Technology",
      publisher: {
        "@id": "https://etosmtechnology.in/#organization",
      },
      inLanguage: "en-US",
      ...(searchActionTarget
        ? {
            potentialAction: {
              "@type": "SearchAction",
              target: searchActionTarget,
              "query-input": "required name=search_term_string",
            },
          }
        : {}),
    },
  ];

  if (resolvedPrimaryImageId) {
    graphNodes.push({
      "@type": "ImageObject",
      "@id": resolvedPrimaryImageId,
      url: primaryImageUrl,
    });
  }

  graphNodes.push({
    "@type": pageType,
    "@id": `${normalizedCanonical}/#webpage`,
    url: webpageUrl || canonicalUrl,
    name: collectionPageName,
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
    isPartOf: {
      "@id": "https://etosmtechnology.in/#website",
    },
    ...(resolvedPrimaryImageId
      ? { primaryImageOfPage: { "@id": resolvedPrimaryImageId } }
      : {}),
    inLanguage: "en-US",
  });

  const schemaData = {
    "@context": "https://schema.org",
    "@graph": graphNodes,
  };

  let ldJsonEl = document.getElementById(JSON_LD_SCRIPT_ID);
  if (!ldJsonEl) {
    ldJsonEl = document.createElement("script");
    ldJsonEl.id = JSON_LD_SCRIPT_ID;
    ldJsonEl.type = "application/ld+json";
    document.head.appendChild(ldJsonEl);
  }
  ldJsonEl.textContent = JSON.stringify(schemaData);
}

const ETOSM_ORIGIN = "https://etosmtechnology.in";

export const PRODUCT_SLUG_REWRITES = {
  "12v-lithium-ion-battery-reliable-rechargeable-power-for-ups-solar-cctv": "12v-6ah-lfp-battery",
  "12v-6ah-battery-reliable-lifepo4-power-for-solar-backup-applications": "12v-6ah-lifepo4-battery",
  "rechargeable-battery-3-7v-reliable-power-for-diy-electronics-portable-devices": "3.7v-2600mah-rechargeable-battery",
  "3-7v-battery-rechargeable-reliable-lithium-ion-power-for-diy-electronics": "3.7v-2600mah-lithium-ion-rechargeable-battery",
  "lfp-battery-pack-12v-15ah-lifepo4-battery-for-reliable-power-solutions": "12v-15ah-lfp-battery-pack-power-solutions",
  "6v-rechargeable-battery-for-reliable-backup-portable-power": "6v-6000mah-rechargeable-battery",
  "12v-battery-pack-12-8v-15ah-lifepo4-battery-for-reliable-backup-power": "12.8v-15mah-lfp-battery-pack-backup-power",
  "rechargeable-lithium-battery-reliable-power-for-electronics-rc-toys-iot-applications": "7.4v-2600mah-rechargeable-lithium-battery",
  "32700-lifepo4-battery-3-2v-6000mah": "3.2v-6.0-lifepo4-battery",
  "4s-2a-lithium-battery-active-balancer": "4s-2a-active-balancer-lifepo4",
  "3-7v-5200mah-lithium-ion-battery-pack-for-reliable-portable-power": "3.7v-5200mah-lithium-ion-battery-pack",
  "12-8v-18ah-lithium-battery-with-bms-for-reliable-power-solutions": "12.8v-18ah-lithium-battery-pack",
  "12v-100ah-deep-cycle-lithium-battery-with-smart-bms-for-reliable-energy-storage": "12v-100ah-deep-cycle-lithium-battery",
  "lithium-cell-holder-33140-battery": "33140-cell-holder-lithium-battery",
  "lithium-cell-holder-32650-battery": "32650-cell-holder-lithium-battery",
  "etosm-3-7v-1200mah-lithium-ion-rechargeable-battery-with-built-in-bms-jst-xh-2-54mm-2-pin-connector": "3.7v-1200mah-lithium-ion-rechargeable-battery",
  "3-2v-6000mah-lifepo4-rechargeable-battery-with-jst-xh-2-54mm-connector": "3-2v-6000mah-lifepo4-rechargeable-battery",
};

/**
 * Resolves the canonical URL slug for a product, applying curated slug rewrites.
 */
export function getProductSlug(product) {
  if (!product) return "";
  if (product.slug && PRODUCT_SLUG_REWRITES[product.slug]) {
    return PRODUCT_SLUG_REWRITES[product.slug];
  }
  const hasLfpModel =
    Array.isArray(product.specifications) &&
    product.specifications.some((s) =>
      String(s?.value || "").toUpperCase().includes("ET-LFP-1286S-ABS")
    );
  if (hasLfpModel) return "12v-6ah-lfp-battery";
  return product.slug || product._id || "";
}

const PRODUCT_SEO_OVERRIDES = {
  "12v-6ah-lfp-battery": {
    slug: "12v-6ah-lfp-battery",
    title: "12V 6Ah LFP Battery | EToSM Technology",
    description:
      "Buy a 12V 6Ah LFP battery for your power needs. Explore a compact lithium iron phosphate battery for backup power and various electrical applications.",
    canonicalUrl: `${ETOSM_ORIGIN}/product/12v-6ah-lfp-battery`,
    schemaName: "12V 6ah lfp battery-– Reliable Rechargeable Power for UPS, Solar & CCTV",
    imageAlt: "12V 6ah lfp battery- Reliable Rechargeable Power for UPS, Solar & CCTV",
    category: "Battery Pack",
    datePublished: "2026-11-30T11:21:11+05:30",
    dateModified: "2026-11-30T11:21:11+05:30",
    ogUpdatedTime: "2026-11-30T11:21:11+05:30",
  },
};

function toPublicProductImageUrl(imgPath) {
  if (!imgPath || typeof imgPath !== "string") return "";
  if (imgPath.startsWith("http://") || imgPath.startsWith("https://")) {
    return imgPath.replace("http://localhost:5000", `${ETOSM_ORIGIN}/api`);
  }
  const normalized = imgPath.startsWith("/") ? imgPath : `/${imgPath}`;
  if (normalized.startsWith("/api/")) {
    return `${ETOSM_ORIGIN}${normalized}`;
  }
  return `${ETOSM_ORIGIN}/api${normalized}`;
}

function getImageMimeType(url) {
  const lower = (url || "").split("?")[0].toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/png";
}

function appendProductMetaTag(attrName, attrValue, content) {
  const el = document.createElement("meta");
  el.setAttribute(attrName, attrValue);
  el.setAttribute("content", content);
  el.setAttribute("data-product-seo", "true");
  document.head.appendChild(el);
}

function clearProductMetaTags() {
  document.querySelectorAll('meta[data-product-seo="true"]').forEach((el) => el.remove());
}

/**
 * Resolves curated product SEO overrides by slug or model specification.
 */
function findProductSeoOverride(product, slugOrId) {
  const candidates = [slugOrId, product?.slug].filter(Boolean);
  for (const key of candidates) {
    if (PRODUCT_SEO_OVERRIDES[key]) {
      return PRODUCT_SEO_OVERRIDES[key];
    }
  }
  const hasLfpModel =
    Array.isArray(product?.specifications) &&
    product.specifications.some((s) =>
      String(s?.value || "").toUpperCase().includes("ET-LFP-1286S-ABS")
    );
  return hasLfpModel ? PRODUCT_SEO_OVERRIDES["12v-6ah-lfp-battery"] : null;
}

/**
 * Updates document <head> SEO meta tags, OpenGraph tags, and Product JSON-LD for a product detail page.
 */
export function applyProductSeoHead(product, slugOrId) {
  if (!product) return;

  const override = findProductSeoOverride(product, slugOrId);
  if (!override) {
    removeSeoJsonLd();
    document.title = product.name
      ? `${product.name} | EToSM Technology`
      : "EToSM Technology";
    return;
  }

  clearProductMetaTags();

  const slug = override.slug || getProductSlug(product) || slugOrId || product._id;
  const canonicalUrl = override?.canonicalUrl || `${ETOSM_ORIGIN}/product/${slug}`;
  const title = override?.title || `${product.name} | EToSM Technology`;
  const description =
    override?.description ||
    (product.description
      ? String(product.description).replace(/\s+/g, " ").trim().slice(0, 160)
      : `Buy ${product.name} online in India from EToSM Technology.`);
  const schemaName = override?.schemaName || product.name;
  const imageAlt = override?.imageAlt || product.name;
  const category = override?.category || product.category || "Electronic Components";
  const inStock = Number(product.stock ?? 0) > 0;
  const rawPrice = Number(product.price || 0);
  const priceText = Number.isInteger(rawPrice) ? String(rawPrice) : rawPrice.toFixed(2);
  const priceFormatted = rawPrice.toFixed(2);
  const datePublished = override?.datePublished || product.createdAt || "";
  const dateModified = override?.dateModified || product.updatedAt || "";
  const ogUpdatedTime = override?.ogUpdatedTime || dateModified;

  const rawImages = [
    ...(Array.isArray(product.images) ? product.images : []),
    ...(product.image ? [product.image] : []),
  ];
  const publicImages = Array.from(
    new Set(rawImages.map(toPublicProductImageUrl).filter(Boolean))
  );
  const primaryImageUrl = publicImages[0] || `${ETOSM_ORIGIN}/logo1.png`;

  document.title = title;
  document.querySelector('meta[name="title"]')?.remove();
  upsertMetaTag("name", "description", description);
  upsertMetaTag(
    "name",
    "robots",
    "follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large"
  );

  let canonicalEl = document.querySelector('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement("link");
    canonicalEl.rel = "canonical";
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.href = canonicalUrl;

  upsertMetaTag("property", "og:locale", "en_US");
  upsertMetaTag("property", "og:type", "product");
  upsertMetaTag("property", "og:title", title);
  upsertMetaTag("property", "og:description", description);
  upsertMetaTag("property", "og:url", canonicalUrl);
  upsertMetaTag("property", "og:site_name", "ETOSM Technology");
  if (ogUpdatedTime) {
    upsertMetaTag("property", "og:updated_time", ogUpdatedTime);
  }

  // Remove any single static og:image* tags so product multi-image OG tags remain authoritative.
  [
    "og:image",
    "og:image:secure_url",
    "og:image:width",
    "og:image:height",
    "og:image:alt",
    "og:image:type",
  ].forEach((prop) => {
    document.querySelectorAll(`meta[property="${prop}"]`).forEach((el) => el.remove());
  });

  const imagesForOg = publicImages.length > 0 ? publicImages : [primaryImageUrl];
  imagesForOg.forEach((imgUrl) => {
    appendProductMetaTag("property", "og:image", imgUrl);
    appendProductMetaTag("property", "og:image:secure_url", imgUrl);
    appendProductMetaTag("property", "og:image:width", "");
    appendProductMetaTag("property", "og:image:height", "");
    appendProductMetaTag("property", "og:image:alt", imageAlt);
    appendProductMetaTag("property", "og:image:type", getImageMimeType(imgUrl));
  });

  appendProductMetaTag("property", "product:price:amount", priceText);
  appendProductMetaTag("property", "product:price:currency", "INR");
  appendProductMetaTag("property", "product:availability", inStock ? "instock" : "outofstock");

  upsertMetaTag("name", "twitter:card", "summary_large_image");
  upsertMetaTag("name", "twitter:title", title);
  upsertMetaTag("name", "twitter:description", description);
  upsertMetaTag("name", "twitter:image", primaryImageUrl);

  const primaryImageId = `${canonicalUrl}/#primaryImage`;
  const webpageId = `${canonicalUrl}/#webpage`;

  const schemaData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Place",
        "@id": `${ETOSM_ORIGIN}/#place`,
        hasMap: ETOSM_MAP_URL,
        address: {
          "@type": "PostalAddress",
          streetAddress: "2/167, Merkukadu",
          addressLocality: "Ramapuram",
          addressRegion: "Tiruchengodu, Namakkal, TamilNadu",
          postalCode: "637202",
          addressCountry: "IN",
        },
      },
      {
        "@type": ["ElectronicsStore", "Organization"],
        "@id": `${ETOSM_ORIGIN}/#organization`,
        name: "ETOSM Technology",
        url: ETOSM_ORIGIN,
        email: "support@etosmtechnology.in",
        address: {
          "@type": "PostalAddress",
          streetAddress: "2/167, Merkukadu",
          addressLocality: "Ramapuram",
          addressRegion: "Tiruchengodu, Namakkal, TamilNadu",
          postalCode: "637202",
          addressCountry: "IN",
        },
        logo: {
          "@type": "ImageObject",
          url: `${ETOSM_ORIGIN}/logo1.png`,
        },
        priceRange: "$$$$",
        openingHours: [
          "Monday,Tuesday,Wednesday,Thursday,Friday,Saturday 09:00-18:00",
        ],
        location: {
          "@id": `${ETOSM_ORIGIN}/#place`,
        },
        image: {
          "@type": "ImageObject",
          url: `${ETOSM_ORIGIN}/logo1.png`,
        },
        telephone: "+91-8807080216",
      },
      {
        "@type": "WebSite",
        "@id": `${ETOSM_ORIGIN}/#website`,
        url: ETOSM_ORIGIN,
        name: "ETOSM Technology",
        publisher: {
          "@id": `${ETOSM_ORIGIN}/#organization`,
        },
        inLanguage: "en-US",
      },
      {
        "@type": "ImageObject",
        "@id": primaryImageId,
        url: primaryImageUrl,
        width: "",
        height: "",
      },
      {
        "@type": "ItemPage",
        "@id": webpageId,
        url: canonicalUrl,
        name: schemaName,
        ...(datePublished ? { datePublished } : {}),
        ...(dateModified ? { dateModified } : {}),
        isPartOf: {
          "@id": `${ETOSM_ORIGIN}/#website`,
        },
        primaryImageOfPage: {
          "@id": primaryImageId,
        },
        inLanguage: "en-US",
      },
      {
        "@type": "Product",
        name: schemaName,
        description,
        ...(datePublished ? { releaseDate: datePublished } : {}),
        category,
        mainEntityOfPage: {
          "@id": webpageId,
        },
        offers: {
          "@type": "Offer",
          price: priceFormatted,
          priceCurrency: "INR",
          availability: inStock
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
          itemCondition: "NewCondition",
          url: canonicalUrl,
          seller: {
            "@type": "Organization",
            "@id": `${ETOSM_ORIGIN}/`,
            name: "ETOSM Technology",
            url: ETOSM_ORIGIN,
            logo: `${ETOSM_ORIGIN}/logo1.png`,
          },
          priceSpecification: {
            price: priceText,
            priceCurrency: "INR",
            valueAddedTaxIncluded: "false",
          },
        },
        "@id": `${canonicalUrl}#richSnippet`,
        image: {
          "@id": primaryImageId,
        },
      },
    ],
  };

  let ldJsonEl = document.getElementById(JSON_LD_SCRIPT_ID);
  if (!ldJsonEl) {
    ldJsonEl = document.createElement("script");
    ldJsonEl.id = JSON_LD_SCRIPT_ID;
    ldJsonEl.type = "application/ld+json";
    document.head.appendChild(ldJsonEl);
  }
  ldJsonEl.textContent = JSON.stringify(schemaData);
}

/**
 * Removes route-scoped SEO tags and Schema.org JSON-LD script on unmount.
 */
export function removeSeoJsonLd() {
  const existing = document.getElementById(JSON_LD_SCRIPT_ID);
  if (existing) {
    existing.remove();
  }
  clearProductMetaTags();
  [
    'meta[name="description"]',
    'meta[name="keywords"]',
    'meta[name="robots"]',
    'meta[name="google-site-verification"]',
    'link[rel="canonical"]',
    'meta[property^="og:"]',
    'meta[name^="twitter:"]',
  ].forEach((sel) => {
    document.querySelectorAll(sel).forEach((el) => el.remove());
  });
}
