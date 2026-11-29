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

/**
 * Removes route-scoped SEO tags and Schema.org JSON-LD script on unmount.
 */
export function removeSeoJsonLd() {
  const existing = document.getElementById(JSON_LD_SCRIPT_ID);
  if (existing) {
    existing.remove();
  }
  document.querySelector('meta[property="og:updated_time"]')?.remove();
  document.querySelector('meta[name="google-site-verification"]')?.remove();
}
