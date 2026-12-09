import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ALL_ROUTE_SEO_LIST } from './src/seo/index.js';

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
  <link rel="canonical" href="${normalizedCanonical}" />${verificationTag}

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
  keywords = '',
  twitterTitle = '',
  canonicalUrl,
  googleSiteVerification = 'pHqtP4T3elcFXAfw2BeE1jn8qT7xYr5qVNXcRsw2IxY',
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
  const keywordsTag = keywords
    ? `\n  <meta name="keywords" content="${escapeHtmlAttr(keywords)}" />`
    : '';
  const verificationTag = googleSiteVerification
    ? `\n  <meta name="google-site-verification" content="${escapeHtmlAttr(googleSiteVerification)}" />`
    : '';

  const metaHtml = `<!-- Primary SEO Meta Tags -->
  <title>${escapeHtmlAttr(title)}</title>
  <meta name="description" content="${escapeHtmlAttr(description)}" />${keywordsTag}
  <meta name="robots" content="follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large" />
  <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />${verificationTag}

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
  <meta name="twitter:title" content="${escapeHtmlAttr(twitterTitle || title)}" />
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

const ROUTE_SEO_CONFIGS = ALL_ROUTE_SEO_LIST.map((entry) => ({
  ...entry,
  head:
    entry.kind === 'product'
      ? buildProductSeoHeadHtml(entry.head)
      : buildSeoHeadHtml(entry.head),
}));

function applySeoReplacement(html, head) {
  const withMeta = /<!-- SEO_META_START -->[\s\S]*?<!-- SEO_META_END -->/.test(html)
    ? html.replace(
        /<!-- SEO_META_START -->[\s\S]*?<!-- SEO_META_END -->/,
        () => head.metaHtml
      )
    : html.replace(
        /<!-- Primary SEO Meta Tags -->[\s\S]*?(?=\r?\n[ \t]*<!-- Favicons)/,
        () => head.metaHtml
      );

  return /<!-- SEO_SCHEMA_START -->[\s\S]*?<!-- SEO_SCHEMA_END -->/.test(withMeta)
    ? withMeta.replace(
        /<!-- SEO_SCHEMA_START -->[\s\S]*?<!-- SEO_SCHEMA_END -->/,
        () => head.schemaHtml
      )
    : withMeta.replace(
        /<!-- Schema\.org Structured Data -->[\s\S]*?<\/script>/,
        () => head.schemaHtml
      );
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
