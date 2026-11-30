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
  openingHours = ['Monday,Tuesday,Wednesday,Thursday,Friday,Saturday 09:00-18:00'],
  searchActionTarget,
  placeId,
  locationId,
  webpageUrl,
  primaryImageUrl,
  datePublished,
  dateModified,
}) {
  const normalizedCanonical = canonicalUrl.replace(/\/+$/, '');
  const resolvedPlaceId = placeId || `${normalizedCanonical}/#place`;
  const resolvedLocationId = locationId || resolvedPlaceId;
  const resolvedPrimaryImageId = primaryImageUrl
    ? `${normalizedCanonical}/#primaryImage`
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
      openingHours,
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
      ...(searchActionTarget
        ? {
            potentialAction: {
              '@type': 'SearchAction',
              target: searchActionTarget,
              'query-input': 'required name=search_term_string',
            },
          }
        : {}),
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
    '@id': `${normalizedCanonical}/#webpage`,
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

function escapeHtmlAttr(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildProductSeoHeadHtml({
  title,
  description,
  canonicalUrl,
  siteName = 'ETOSM Technology',
  ogUpdatedTime = '',
  images = [],
  imageAlt,
  price,
  priceFormatted,
  availabilityMeta = 'instock',
  schemaAvailability = 'https://schema.org/InStock',
  schemaName,
  category = 'Electronic Components',
  datePublished = '',
  dateModified = '',
}) {
  const safeImages =
    images.length > 0 ? images : ['https://etosmtechnology.in/logo1.png'];
  const primaryImage = safeImages[0];
  const primaryImageId = `${canonicalUrl}/#primaryImage`;
  const webpageId = `${canonicalUrl}/#webpage`;

  const ogImageTags = safeImages
    .map(
      (imgUrl) => `  <meta property="og:image" content="${escapeHtmlAttr(imgUrl)}" />
  <meta property="og:image:secure_url" content="${escapeHtmlAttr(imgUrl)}" />
  <meta property="og:image:width" content="" />
  <meta property="og:image:height" content="" />
  <meta property="og:image:alt" content="${escapeHtmlAttr(imageAlt || title)}" />
  <meta property="og:image:type" content="${imgUrl.toLowerCase().endsWith('.jpg') || imgUrl.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : imgUrl.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png'}" />`
    )
    .join('\n');

  const ogUpdatedTag = ogUpdatedTime
    ? `\n  <meta property="og:updated_time" content="${escapeHtmlAttr(ogUpdatedTime)}" />`
    : '';

  const metaHtml = `<!-- Primary SEO Meta Tags -->
  <title>${escapeHtmlAttr(title)}</title>
  <meta name="description" content="${escapeHtmlAttr(description)}" />
  <meta name="robots" content="follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large" />
  <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />

  <!-- Open Graph / Facebook -->
  <meta property="og:locale" content="en_US" />
  <meta property="og:type" content="product" />
  <meta property="og:title" content="${escapeHtmlAttr(title)}" />
  <meta property="og:description" content="${escapeHtmlAttr(description)}" />
  <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />
  <meta property="og:site_name" content="${escapeHtmlAttr(siteName)}" />${ogUpdatedTag}
${ogImageTags}
  <meta property="product:price:amount" content="${escapeHtmlAttr(price)}" />
  <meta property="product:price:currency" content="INR" />
  <meta property="product:availability" content="${escapeHtmlAttr(availabilityMeta)}" />

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtmlAttr(title)}" />
  <meta name="twitter:description" content="${escapeHtmlAttr(description)}" />
  <meta name="twitter:image" content="${escapeHtmlAttr(primaryImage)}" />`;

  const schemaData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Place',
        '@id': 'https://etosmtechnology.in/#place',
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
        '@type': ['ElectronicsStore', 'Organization'],
        '@id': 'https://etosmtechnology.in/#organization',
        name: 'ETOSM Technology',
        url: 'https://etosmtechnology.in',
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
          '@id': 'https://etosmtechnology.in/#place',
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
        url: 'https://etosmtechnology.in',
        name: 'ETOSM Technology',
        publisher: {
          '@id': 'https://etosmtechnology.in/#organization',
        },
        inLanguage: 'en-US',
      },
      {
        '@type': 'ImageObject',
        '@id': primaryImageId,
        url: primaryImage,
        width: '',
        height: '',
      },
      {
        '@type': 'ItemPage',
        '@id': webpageId,
        url: canonicalUrl,
        name: schemaName || title,
        ...(datePublished ? { datePublished } : {}),
        ...(dateModified ? { dateModified } : {}),
        isPartOf: {
          '@id': 'https://etosmtechnology.in/#website',
        },
        primaryImageOfPage: {
          '@id': primaryImageId,
        },
        inLanguage: 'en-US',
      },
      {
        '@type': 'Product',
        name: schemaName || title,
        description,
        ...(datePublished ? { releaseDate: datePublished } : {}),
        category,
        mainEntityOfPage: {
          '@id': webpageId,
        },
        offers: {
          '@type': 'Offer',
          price: priceFormatted || `${Number(price || 0).toFixed(2)}`,
          priceCurrency: 'INR',
          availability: schemaAvailability,
          itemCondition: 'NewCondition',
          url: canonicalUrl,
          seller: {
            '@type': 'Organization',
            '@id': 'https://etosmtechnology.in/',
            name: 'ETOSM Technology',
            url: 'https://etosmtechnology.in',
            logo: 'https://etosmtechnology.in/logo1.png',
          },
          priceSpecification: {
            price: String(price),
            priceCurrency: 'INR',
            valueAddedTaxIncluded: 'false',
          },
        },
        '@id': `${canonicalUrl}#richSnippet`,
        image: {
          '@id': primaryImageId,
        },
      },
    ],
  };

  const schemaHtml = `<!-- Schema.org Structured Data -->
  <script id="category-schema-jsonld" type="application/ld+json">
  ${JSON.stringify(schemaData, null, 2).split('\n').join('\n  ')}
  </script>`;

  return { metaHtml, schemaHtml };
}

const ROUTE_SEO_CONFIGS = [
  {
    paths: ['/', '/home'],
    outputDirs: [['home']],
    head: buildSeoHeadHtml({
      title: 'Electronic Components Online India | EToSM',
      description:
        'Find electronic components online in India at EToSM Technology. Explore power electronic components, battery packs, amplifiers and BMS solutions.',
      keywords: 'Electronic Components Online India',
      canonicalUrl: 'https://etosmtechnology.in/',
      googleSiteVerification: 'pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY',
      siteName: 'EToSM Technology',
      ogType: 'website',
      ogUpdatedTime: '2026-11-28T10:45:54+05:30',
      twitterTitle: 'Electronic Components Online India | EToSM',
      collectionPageName: 'Electronic Components Online India | EToSM',
      pageType: 'WebPage',
      organizationType: ['ElectronicsStore', 'Organization'],
      openingHours: 'Mo-Sa 09:00-18:00',
      searchActionTarget: 'https://etosmtechnology.in/?s={search_term_string}',
      placeId: 'https://etosmtechnology.in/#place',
      locationId: 'https://etosmtechnology.in/#place',
      webpageUrl: 'https://etosmtechnology.in/',
      primaryImageUrl: 'https://etosmtechnology.in/logo1.png',
      datePublished: '2026-06-11T14:59:29+05:30',
      dateModified: '2026-11-28T10:45:54+05:30',
    }),
  },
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
  {
    paths: ['/product/12v-6ah-lfp-battery'],
    outputDirs: [['product', '12v-6ah-lfp-battery']],
    head: buildProductSeoHeadHtml({
      title: '12V 6Ah LFP Battery | EToSM Technology',
      description:
        'Buy a 12V 6Ah LFP battery for your power needs. Explore a compact lithium iron phosphate battery for backup power and various electrical applications.',
      canonicalUrl: 'https://etosmtechnology.in/product/12v-6ah-lfp-battery',
      siteName: 'ETOSM Technology',
      ogUpdatedTime: '2026-11-30T11:21:11+05:30',
      images: [
        'https://etosmtechnology.in/api/uploads/1781889934077.png',
        'https://etosmtechnology.in/api/uploads/1781889934575.png',
        'https://etosmtechnology.in/api/uploads/1781889934876.png',
        'https://etosmtechnology.in/api/uploads/1781889934981.png',
        'https://etosmtechnology.in/api/uploads/1781889935281.png',
      ],
      imageAlt: '12V 6ah lfp battery- Reliable Rechargeable Power for UPS, Solar & CCTV',
      price: '1439',
      priceFormatted: '1439.00',
      availabilityMeta: 'instock',
      schemaAvailability: 'https://schema.org/InStock',
      schemaName: '12V 6ah lfp battery-– Reliable Rechargeable Power for UPS, Solar & CCTV',
      category: 'Battery Pack',
      datePublished: '2026-11-30T11:21:11+05:30',
      dateModified: '2026-11-30T11:21:11+05:30',
    }),
  },
];

function applySeoReplacement(html, head) {
  return html
    .replace(
      /<!-- SEO_META_START -->[\s\S]*?<!-- SEO_META_END -->/,
      () => head.metaHtml
    )
    .replace(
      /<!-- SEO_SCHEMA_START -->[\s\S]*?<!-- SEO_SCHEMA_END -->/,
      () => head.schemaHtml
    );
}

async function fetchDynamicProductHead(cleanPath) {
  const match = cleanPath.match(/^\/product\/([^/]+)$/);
  if (!match) return null;
  const slugOrId = decodeURIComponent(match[1]);
  try {
    const res = await fetch(`http://localhost:5000/products/${encodeURIComponent(slugOrId)}`, {
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) return null;
    const product = await res.json();
    if (!product?.name) return null;

    const toPublicImage = (img) => {
      if (!img || typeof img !== 'string') return '';
      if (img.startsWith('http://') || img.startsWith('https://')) {
        return img.replace('http://localhost:5000', 'https://etosmtechnology.in/api');
      }
      const norm = img.startsWith('/') ? img : `/${img}`;
      return norm.startsWith('/api/')
        ? `https://etosmtechnology.in${norm}`
        : `https://etosmtechnology.in/api${norm}`;
    };

    const images = Array.from(
      new Set([
        ...(Array.isArray(product.images) ? product.images : []),
        ...(product.image ? [product.image] : []),
      ].map(toPublicImage).filter(Boolean))
    );

    const rawPrice = Number(product.price || 0);
    const priceStr = Number.isInteger(rawPrice) ? String(rawPrice) : rawPrice.toFixed(2);
    const inStock = Number(product.stock ?? 0) > 0;
    const rawSlug = product.slug || slugOrId;
    const slugRewrites = {
      '12v-lithium-ion-battery-reliable-rechargeable-power-for-ups-solar-cctv': '12v-6ah-lfp-battery',
      '12v-6ah-battery-reliable-lifepo4-power-for-solar-backup-applications': '12v-6ah-lifepo4-battery',
      'rechargeable-battery-3-7v-reliable-power-for-diy-electronics-portable-devices': '3.7v-2600mah-rechargeable-battery',
      '3-7v-battery-rechargeable-reliable-lithium-ion-power-for-diy-electronics': '3.7v-2600mah-lithium-ion-rechargeable-battery',
      'lfp-battery-pack-12v-15ah-lifepo4-battery-for-reliable-power-solutions': '12v-15ah-lfp-battery-pack-power-solutions',
      '6v-rechargeable-battery-for-reliable-backup-portable-power': '6v-6000mah-rechargeable-battery',
      '12v-battery-pack-12-8v-15ah-lifepo4-battery-for-reliable-backup-power': '12.8v-15mah-lfp-battery-pack-backup-power',
      'rechargeable-lithium-battery-reliable-power-for-electronics-rc-toys-iot-applications': '7.4v-2600mah-rechargeable-lithium-battery',
      '32700-lifepo4-battery-3-2v-6000mah': '3.2v-6.0-lifepo4-battery',
      '4s-2a-lithium-battery-active-balancer': '4s-2a-active-balancer-lifepo4',
      '3-7v-5200mah-lithium-ion-battery-pack-for-reliable-portable-power': '3.7v-5200mah-lithium-ion-battery-pack',
      '12-8v-18ah-lithium-battery-with-bms-for-reliable-power-solutions': '12.8v-18ah-lithium-battery-pack',
      '12v-100ah-deep-cycle-lithium-battery-with-smart-bms-for-reliable-energy-storage': '12v-100ah-deep-cycle-lithium-battery',
      'lithium-cell-holder-33140-battery': '33140-cell-holder-lithium-battery',
      'lithium-cell-holder-32650-battery': '32650-cell-holder-lithium-battery',
      'etosm-3-7v-1200mah-lithium-ion-rechargeable-battery-with-built-in-bms-jst-xh-2-54mm-2-pin-connector': '3.7v-1200mah-lithium-ion-rechargeable-battery',
      '3-2v-6000mah-lifepo4-rechargeable-battery-with-jst-xh-2-54mm-connector': '3-2v-6000mah-lifepo4-rechargeable-battery',
    };
    const slug = slugRewrites[rawSlug] || rawSlug;

    return buildProductSeoHeadHtml({
      title: `${product.name} | EToSM Technology`,
      description: product.description
        ? String(product.description).replace(/\s+/g, ' ').trim().slice(0, 160)
        : `Buy ${product.name} online in India from EToSM Technology.`,
      canonicalUrl: `https://etosmtechnology.in/product/${slug}`,
      images,
      imageAlt: product.name,
      price: priceStr,
      priceFormatted: rawPrice.toFixed(2),
      availabilityMeta: inStock ? 'instock' : 'outofstock',
      schemaAvailability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      schemaName: product.name,
      category: product.category || 'Electronic Components',
    });
  } catch {
    return null;
  }
}

function isConfiguredSeoPath(urlPath = '') {
  const cleanPath = (urlPath.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
  return ROUTE_SEO_CONFIGS.some((cfg) => cfg.paths.includes(cleanPath));
}

function isUnconfiguredProductPath(urlPath = '') {
  const cleanPath = (urlPath.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
  return cleanPath.startsWith('/product/') && !isConfiguredSeoPath(cleanPath);
}

function stripCustomProductHead(html) {
  return html.replace(
    /<head>[\s\S]*?<\/head>/i,
    `<head></head>`
  );
}

function moveDevScriptsOutOfHead(html) {
  const headMatch = html.match(/<head>([\s\S]*?)<\/head>/i);
  if (!headMatch) return html;
  const scriptsInHead = headMatch[1].match(/<script[\s\S]*?<\/script>/gi) || [];
  let result = html.replace(/<head>[\s\S]*?<\/head>/i, '<head></head>');
  if (scriptsInHead.length > 0) {
    result = result.replace(
      /<script\s+type="module"\s+src="\/src\/index\.jsx"><\/script>/i,
      `${scriptsInHead.join('\n  ')}\n  <script type="module" src="/src/index.jsx"></script>`
    );
  }
  return result;
}

function injectRouteSeoHead(html, urlPath = '') {
  const cleanPath = (urlPath.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
  const matched = ROUTE_SEO_CONFIGS.find((cfg) => cfg.paths.includes(cleanPath));
  if (!matched) {
    if (cleanPath.startsWith('/product/')) {
      return stripCustomProductHead(html);
    }
    return html;
  }
  return applySeoReplacement(html, matched.head);
}

function routeSeoHeadPlugin() {
  return {
    name: 'etosm-route-seo-head',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isUnconfiguredProductPath(req.originalUrl || req.url || '')) {
          return next();
        }
        const origEnd = res.end.bind(res);
        res.end = function (chunk, encoding, cb) {
          const contentType = String(res.getHeader('content-type') || '');
          if (chunk && contentType.includes('text/html')) {
            const rawHtml = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
            const cleaned = moveDevScriptsOutOfHead(rawHtml);
            res.setHeader('content-length', Buffer.byteLength(cleaned, 'utf8'));
            return origEnd(cleaned, 'utf8', cb);
          }
          return origEnd(chunk, encoding, cb);
        };
        next();
      });
    },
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
        const dirs = cfg.outputDirs || [cfg.outputDir];
        for (const segments of dirs) {
          const targetDir = path.join(buildDir, ...segments);
          fs.mkdirSync(targetDir, { recursive: true });
          fs.writeFileSync(path.join(targetDir, 'index.html'), routeHtml, 'utf-8');
        }
      }
    },
  };
}

function alignBuiltCssBeforeFaviconsPlugin() {
  return {
    name: 'etosm-align-built-css',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx?.server) {
          if (isUnconfiguredProductPath(ctx?.originalUrl || '')) {
            return html;
          }
          const devBlocks = [
            '  <link rel="stylesheet" href="/src/pages/CustomerService.css" />',
            '  <link rel="stylesheet" href="/src/index.css" />',
            '',
            '  <!-- CSS -->',
            '  <link rel="stylesheet" href="/src/components/Header.css" />',
            '  <link rel="stylesheet" href="/src/ShopHub.css" />',
            '  <link rel="stylesheet" href="/src/components/Hero.css" />',
            '  <link rel="stylesheet" href="/src/components/Categories.css" />',
            '  <link rel="stylesheet" href="/src/components/CollectionGrid.css" />',
            '  <link rel="stylesheet" href="/src/components/Footer.css" />',
          ].join('\n');

          return html.replace(
            /\r?\n[ \t]*\r?\n([ \t]*(?:<!-- SEO_SCHEMA_START -->|<!-- Schema\.org Structured Data -->))/,
            `\n${devBlocks}\n\n$1`
          );
        }

        const cssLinks = [];
        const withoutCss = html.replace(
          /[ \t]*<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">\r?\n?/g,
          (match, href) => {
            cssLinks.push(href);
            return '';
          }
        );
        if (cssLinks.length === 0) return html;
        const cssTags = cssLinks
          .map((href) => `  <link rel="stylesheet" crossorigin href="${href}" />`)
          .join('\n');
        const cssBlock = `  <!-- CSS -->\n${cssTags}\n\n`;
        return withoutCss.replace(
          /([ \t]*(?:<!-- SEO_SCHEMA_START -->|<!-- Schema\.org Structured Data -->))/,
          `${cssBlock}$1`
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
