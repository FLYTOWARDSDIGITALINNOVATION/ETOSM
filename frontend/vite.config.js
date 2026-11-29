import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const ETOSM_MAP_URL =
  'https://www.google.com/maps/search/?api=1&query=ETOSM+Technology%2C+2%2F167%2C+Ramapuram%2C+Tiruchengode%2C+Tamil+Nadu+637202';

function buildSeoHeadHtml({
  title,
  description,
  keywords,
  canonicalUrl,
  siteName,
  twitterTitle,
  collectionPageName,
  googleSiteVerification,
  ogType = 'article',
  ogUpdatedTime,
  pageType = 'CollectionPage',
  organizationType = 'ElectronicsStore',
  organizationName = 'ETOSM Technology',
  placeId,
  locationId,
  webpageUrl,
  primaryImageUrl,
  datePublished,
  dateModified,
}) {
  const resolvedPlaceId = placeId || `${canonicalUrl}/#place`;
  const resolvedLocationId = locationId || resolvedPlaceId;
  const resolvedPrimaryImageId = primaryImageUrl
    ? `${canonicalUrl}/#primaryImage`
    : null;

  const graphNodes = [
    {
      '@type': 'Place',
      '@id': resolvedPlaceId,
      hasMap: ETOSM_MAP_URL,
      address: {
        '@type': 'PostalAddress',
        streetAddress: '2/167, Merkukadu',
        addressLocality: 'Ramapuram',
        addressRegion: 'Tiruchengodu, Namakkal, TamilNadu',
        postalCode: '637202',
        addressCountry: 'IN',
      },
    },
    {
      '@type': organizationType,
      '@id': 'https://etosmtechnology.in/#organization',
      name: organizationName,
      url: 'https://etosmtechnology.in/',
      email: 'support@etosmtechnology.in',
      address: {
        '@type': 'PostalAddress',
        streetAddress: '2/167, Merkukadu',
        addressLocality: 'Ramapuram',
        addressRegion: 'Tiruchengodu, Namakkal, TamilNadu',
        postalCode: '637202',
        addressCountry: 'IN',
      },
      logo: {
        '@type': 'ImageObject',
        url: 'https://etosmtechnology.in/logo1.png',
      },
      priceRange: '$$$$',
      openingHours: [
        'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday 09:00-18:00',
      ],
      location: {
        '@id': resolvedLocationId,
      },
      image: {
        '@type': 'ImageObject',
        url: 'https://etosmtechnology.in/logo1.png',
      },
      telephone: '+91-8807080216',
    },
    {
      '@type': 'WebSite',
      '@id': 'https://etosmtechnology.in/#website',
      url: 'https://etosmtechnology.in/',
      name: 'ETOSM Technology',
      publisher: {
        '@id': 'https://etosmtechnology.in/#organization',
      },
      inLanguage: 'en-US',
    },
  ];

  if (resolvedPrimaryImageId) {
    graphNodes.push({
      '@type': 'ImageObject',
      '@id': resolvedPrimaryImageId,
      url: primaryImageUrl,
    });
  }

  const webPageNode = {
    '@type': pageType,
    '@id': `${canonicalUrl}/#webpage`,
    url: webpageUrl || canonicalUrl,
    name: collectionPageName,
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
    isPartOf: {
      '@id': 'https://etosmtechnology.in/#website',
    },
    ...(resolvedPrimaryImageId
      ? { primaryImageOfPage: { '@id': resolvedPrimaryImageId } }
      : {}),
    inLanguage: 'en-US',
  };
  graphNodes.push(webPageNode);

  const schemaData = {
    '@context': 'https://schema.org',
    '@graph': graphNodes,
  };

  const keywordsTag = keywords
    ? `\n  <meta name="keywords" content="${keywords}" />`
    : '';
  const verificationTag = googleSiteVerification
    ? `\n  <meta name="google-site-verification" content="${googleSiteVerification}" />`
    : '';
  const ogUpdatedTimeTag = ogUpdatedTime
    ? `\n  <meta property="og:updated_time" content="${ogUpdatedTime}" />`
    : '';

  const metaHtml = `<!-- Primary SEO Meta Tags -->
  <title>${title}</title>
  <meta name="description" content="${description}" />${keywordsTag}
  <meta name="robots" content="follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large" />
  <link rel="canonical" href="${canonicalUrl}" />${verificationTag}

  <!-- Open Graph / Facebook -->
  <meta property="og:locale" content="en_US" />
  <meta property="og:type" content="${ogType}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${canonicalUrl}" />
  <meta property="og:site_name" content="${siteName}" />${ogUpdatedTimeTag}
  <meta property="og:image" content="https://etosmtechnology.in/logo512.png" />
  <meta property="og:image:width" content="512" />
  <meta property="og:image:height" content="512" />
  <meta property="og:image:alt" content="EToSM Technology Logo" />

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${twitterTitle || title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:url" content="${canonicalUrl}" />
  <meta name="twitter:image" content="https://etosmtechnology.in/logo512.png" />`;

  const schemaHtml = `<!-- Schema.org Structured Data -->
  <script id="category-schema-jsonld" type="application/ld+json">
  ${JSON.stringify(schemaData, null, 2).split('\n').join('\n  ')}
  </script>`;

  return { metaHtml, schemaHtml };
}

const ROUTE_SEO_CONFIGS = [
  {
    paths: ['/about'],
    outputDir: ['about'],
    head: buildSeoHeadHtml({
      title: 'Electronic Components Supplier in India | EToSM',
      description:
        'Get to know EToSM Technology, an electronic components supplier in India committed to product quality, customer support, and building lasting business relationships.',
      keywords: 'Electronic Components Supplier in India',
      canonicalUrl: 'https://etosmtechnology.in/about',
      googleSiteVerification: 'pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY',
      siteName: 'EToSM Technology',
      ogUpdatedTime: '2026-11-28T10:45:54+05:30',
      twitterTitle: 'Electronic Components Supplier in India | EToSM',
      collectionPageName: 'About Us ETOSM Technology',
      pageType: 'AboutPage',
      organizationType: ['ElectronicsStore', 'Organization'],
      placeId: 'https://etosmtechnology.in/#place',
      locationId: 'https://etosmtechnology.in/#place',
      webpageUrl: 'https://etosmtechnology.in/about/',
      primaryImageUrl: 'https://etosmtechnology.in/logo1.png',
      datePublished: '2026-06-11T14:59:29+05:30',
      dateModified: '2026-11-28T10:45:54+05:30',
    }),
  },
  {
    paths: ['/contact'],
    outputDir: ['contact'],
    head: buildSeoHeadHtml({
      title: 'Contact EToSM Technology for Product Enquiries',
      description:
        'Contact EToSM Technology for electronic component enquiries, technical support and project requirements. Call or email our team for assistance today.',
      keywords: 'Contact EToSM Technology',
      canonicalUrl: 'https://etosmtechnology.in/contact',
      googleSiteVerification: 'pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY',
      siteName: 'EToSM Technology',
      ogUpdatedTime: '2026-11-28T10:45:54+05:30',
      twitterTitle: 'Contact EToSM Technology for Product Enquiries',
      collectionPageName: 'Contact Us - ETOSM Technology',
      pageType: 'ContactPage',
      organizationType: ['ElectronicsStore', 'Organization'],
      organizationName: 'ETOSM Technology India',
      placeId: 'https://etosmtechnology.in/#place',
      locationId: 'https://etosmtechnology.in/#place',
      webpageUrl: 'https://etosmtechnology.in/contact',
      primaryImageUrl: 'https://etosmtechnology.in/logo1.png',
      datePublished: '2026-06-11T14:59:29+05:30',
      dateModified: '2026-11-28T10:45:54+05:30',
    }),
  },
  {
    paths: ['/all-products'],
    outputDir: ['all-products'],
    head: buildSeoHeadHtml({
      title: 'Electronic Components for Various Applications | EToSM',
      description:
        'Explore electronic components for various applications at EToSM Technology, including power supplies, lithium batteries, BMS modules and electronic products.',
      keywords: 'electronic components for various applications',
      canonicalUrl: 'https://etosmtechnology.in/all-products',
      googleSiteVerification: 'pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY',
      ogType: 'website',
      siteName: 'EToSM Technology',
      ogUpdatedTime: '2026-11-28T11:09:58+05:30',
      twitterTitle: 'Electronic Components for Various Applications | EToSM',
      collectionPageName: 'ETOSM Technology Products',
      pageType: 'CollectionPage',
      organizationType: 'ElectronicsStore',
      placeId: 'https://etosmtechnology.in/#place',
      locationId: 'https://etosmtechnology.in/#place',
      webpageUrl: 'https://etosmtechnology.in/all-products/',
    }),
  },
  {
    paths: [
      '/category/battery-packs',
      '/category/battery-packs-products',
      '/battery-packs',
      '/battery-packs-products',
    ],
    outputDir: ['category', 'battery-packs'],
    head: buildSeoHeadHtml({
      title: 'Battery Packs and Power Solutions | EToSM Technology',
      description:
        'Explore battery packs, Lithium-Ion batteries, LiFePO4 batteries, and accessories from EToSM Technology for various electronic and industrial applications.',
      canonicalUrl: 'https://etosmtechnology.in/category/battery-packs',
      siteName: 'EToSM Technology',
      twitterTitle: 'Category - Battery Packs-ETOSM Technology',
      collectionPageName: 'Battery Packs-ETOSM Technology',
    }),
  },
  {
    paths: [
      '/category/battery-packs/lithium-ion-battery',
      '/category/battery-packs/lithium-ion',
    ],
    outputDir: ['category', 'battery-packs', 'lithium-ion-battery'],
    head: buildSeoHeadHtml({
      title: 'Lithium-Ion Battery Solutions | ETOSM Technology',
      description:
        'Explore lithium-ion battery solutions from EToSM Technology for various applications. Find suitable battery options to meet your power and performance needs.',
      keywords: 'Lithium-Ion Battery, Lithium-Ion Battery Solution',
      canonicalUrl:
        'https://etosmtechnology.in/category/battery-packs/lithium-ion-battery',
      siteName: 'ETOSM Technology',
      twitterTitle: 'Lithium-Ion Battery Solutions | ETOSM Technology',
      collectionPageName: 'Lithium Ion - ETOSM Technology',
    }),
  },
  {
    paths: [
      '/category/battery-packs/lifepo4-battery',
      '/category/battery-packs/lifepo4',
    ],
    outputDir: ['category', 'battery-packs', 'lifepo4-battery'],
    head: buildSeoHeadHtml({
      title: 'LiFePO4 (LFP) Battery Solutions | EToSM Technology',
      description:
        'Explore LiFePO4 (LFP) battery solutions from EToSM Technology for backup power, solar systems and electronic applications.',
      keywords: 'LiFePO4(LFP) Battery',
      canonicalUrl:
        'https://etosmtechnology.in/category/battery-packs/lifepo4-battery',
      siteName: 'ETOSM Technology',
      twitterTitle: 'LiFePO4 (LFP) Battery Solutions | EToSM Technology',
      collectionPageName: 'LiFePO4 Battery - ETOSM Technology',
    }),
  },
  {
    paths: [
      '/category/battery-packs/battery-accessories',
      '/category/battery-packs/accessories',
    ],
    outputDir: ['category', 'battery-packs', 'battery-accessories'],
    head: buildSeoHeadHtml({
      title: 'Battery Accessories | EToSM Technology',
      description:
        'Explore battery accessories at EToSM Technology for battery connections, power setups and various battery applications. Find suitable accessories for your needs.',
      keywords: 'Battery Accessories',
      canonicalUrl:
        'https://etosmtechnology.in/category/battery-packs/battery-accessories',
      siteName: 'ETOSM Technology',
      twitterTitle: 'Battery Accessories | EToSM Technology',
      collectionPageName: 'Battery Accessories - ETOSM Technology',
    }),
  },
];

function injectRouteSeoHead(html, urlPath = '') {
  const cleanPath = (urlPath.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
  const matched = ROUTE_SEO_CONFIGS.find((cfg) => cfg.paths.includes(cleanPath));
  if (!matched) {
    return html;
  }
  return html
    .replace(
      /<!-- SEO_META_START -->[\s\S]*?<!-- SEO_META_END -->/,
      () => matched.head.metaHtml
    )
    .replace(
      /<!-- SEO_SCHEMA_START -->[\s\S]*?<!-- SEO_SCHEMA_END -->/,
      () => matched.head.schemaHtml
    );
}

function routeSeoHeadPlugin() {
  return {
    name: 'etosm-route-seo-head',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        return injectRouteSeoHead(html, ctx?.originalUrl || '');
      },
    },
    closeBundle() {
      const buildDir = path.resolve(__dirname, 'build');
      const indexHtmlPath = path.join(buildDir, 'index.html');
      if (!fs.existsSync(indexHtmlPath)) return;

      const builtHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
      for (const cfg of ROUTE_SEO_CONFIGS) {
        const routeHtml = injectRouteSeoHead(builtHtml, cfg.paths[0]);
        const targetDir = path.join(buildDir, ...cfg.outputDir);
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(path.join(targetDir, 'index.html'), routeHtml, 'utf-8');
      }
    },
  };
}

function alignBuiltCssBeforeFaviconsPlugin() {
  return {
    name: 'etosm-align-built-css',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const cssLinks = [];
        const withoutCss = html.replace(
          /[ \t]*<link rel="stylesheet" crossorigin href="\/assets\/[^"]+\.css">\r?\n?/g,
          (match) => {
            cssLinks.push(match.trim());
            return '';
          }
        );
        if (cssLinks.length === 0) return html;
        const cssBlock = `  <!-- CSS -->\n  ${cssLinks.join('\n  ')}\n\n`;
        return withoutCss.replace(
          '  <!-- Favicons for All Browsers',
          `${cssBlock}  <!-- Favicons for All Browsers`
        );
      },
    },
  };
}

export default defineConfig({
    plugins: [react(), routeSeoHeadPlugin(), alignBuiltCssBeforeFaviconsPlugin()],
    server: {
        port: 3000,
        open: true,
        host: true,
    },
    build: {
        outDir: 'build',
        rollupOptions: {
            output: {
                manualChunks(id) {
                    if (id.includes('node_modules')) {
                        return 'vendor';
                    }
                }
            }
        }
    },
});
