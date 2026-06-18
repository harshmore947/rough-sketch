#!/usr/bin/env node
/**
 * One-shot, idempotent: ensures the X2 CPL product exists and attaches the
 * X4 CPL / Dark CPL product imagery to the filter products. Images are
 * ingested by Shopify from their source URLs; each is alt-tagged ("X4 CPL" /
 * "Dark CPL") so the storefront can switch the photo by selected filter type.
 *
 * Run: node scripts/populate-products.mjs   (DRY_RUN=1 to preview)
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const GQL = join(HERE, 'graphql');
const STORE = process.env.SHOPIFY_FLAG_STORE || 'rough-sketch-woybxotn.myshopify.com';
const VER = process.env.SHOPIFY_API_VERSION || '2026-04';

const CDN = 'https://cdn.shopify.com/s/files/1/1804/8663';
// handle -> [ [imageUrl, altType], ... ]
const MEDIA = {
  'x4-cpl-magnetic': [
    [`${CDN}/files/X4CPL1-stopMark2Magnetic-BreakthroughFilters.jpg`, 'X4 CPL'],
    [`${CDN}/files/MARK_II_Magnetic_X4_Dark_CPL_10-stop.jpg`, 'Dark CPL'],
  ],
  'x4-cpl': [
    [`${CDN}/products/X4_CPL_BREAKTHROUGH_FILTERS_CIRCULAR_POLARIZER-1.jpg`, 'X4 CPL'],
    [`${CDN}/products/DARK_CPL_BREAKTHROUGH_FILTERS_CIRCULAR_POLARIZER-1.jpg`, 'Dark CPL'],
  ],
  'x4-cpl-photo-dropin': [
    [`${CDN}/products/X4-CPL-DROP-IN-FILTER-SYSTEM-BREAKTHROUGH.png`, 'X4 CPL'],
    [`${CDN}/products/DARK-CPL-DROP-IN-FILTER-BREAKTHROUGH-FITLERS.png`, 'Dark CPL'],
  ],
  // Real Cinema DFM drop-in shots from breakthrough.photography/products/drop-in-filters-kits.
  'x4-cpl-cinema-dropin': [
    [`${CDN}/products/CINEMA-DFM-FILTERS-1-5.jpg`, 'X4 CPL'],
    [`${CDN}/products/CINEMA-DFM-FILTERS-1-8.jpg`, 'Dark CPL'],
  ],
  'x2-cpl': [
    [`${CDN}/products/Polarizer_Filter-162R2-Edit-Edit.jpg`, 'X2 CPL'],
  ],
};

const X2_SIZES = ['39mm', '43mm', '46mm', '49mm', '52mm', '55mm', '58mm', '62mm', '67mm', '72mm', '77mm', '82mm'];

function gql(file, variables, mutate) {
  if (process.env.DRY_RUN) { console.log(`  (dry) ${file}`); return {}; }
  const args = ['store', 'execute', '--store', STORE, '--version', VER,
    '--query-file', join(GQL, file), '--variables', JSON.stringify(variables ?? {}), '--json'];
  if (mutate) args.push('--allow-mutations');
  let out;
  try {
    out = execFileSync('shopify', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    throw new Error(`execute failed (${file}): ${(e.stdout || '') + (e.stderr || '') || e.message}`);
  }
  const json = JSON.parse(out);
  if (json.errors) throw new Error(`GraphQL errors (${file}): ${JSON.stringify(json.errors)}`);
  return json.data || json;
}

function lookup(handle) {
  const d = gql('productByHandle.graphql', { identifier: { handle } });
  return d.productByIdentifier || null;
}

function ensureX2() {
  const existing = lookup('x2-cpl');
  if (existing) { console.log('  = x2-cpl exists'); return existing.id; }
  const input = {
    handle: 'x2-cpl', title: 'X2 CPL', vendor: 'Breakthrough', productType: 'Threaded',
    status: 'ACTIVE', tags: ['cpl', 'x2', 'polarizer'],
    descriptionHtml: '<p>X2 CPL circular polarizer.</p>',
    productOptions: [{ name: 'Filter size', position: 1, values: X2_SIZES.map((v) => ({ name: v })) }],
    variants: X2_SIZES.map((s) => ({ optionValues: [{ optionName: 'Filter size', name: s }], price: '79.00' })),
  };
  const d = gql('productSet.graphql', { identifier: { handle: 'x2-cpl' }, input }, true);
  const r = d.productSet;
  if (r.userErrors && r.userErrors.length) throw new Error(`x2 productSet: ${JSON.stringify(r.userErrors)}`);
  console.log(`  + created x2-cpl (${r.product.variantsCount.count} variants)`);
  // publish
  const pubs = gql('publications.graphql', {});
  const online = (pubs.publications?.nodes || []).find((n) => /online store/i.test(n.name));
  if (online) {
    gql('publishablePublish.graphql', { id: r.product.id, input: [{ publicationId: online.id }] }, true);
    console.log('  ✓ published x2-cpl');
  }
  return r.product.id;
}

function addMedia(handle) {
  const prod = lookup(handle);
  if (!prod) { console.warn(`  ! ${handle} not found, skipping media`); return; }
  const have = new Set((prod.media?.nodes || []).map((m) => (m.alt || '').trim()));
  const todo = (MEDIA[handle] || []).filter(([, alt]) => !have.has(alt));
  if (!todo.length) { console.log(`  = ${handle} media already present`); return; }
  const media = todo.map(([originalSource, alt]) => ({ originalSource, alt, mediaContentType: 'IMAGE' }));
  const d = gql('productCreateMedia.graphql', { productId: prod.id, media }, true);
  const r = d.productCreateMedia;
  if (r.mediaUserErrors && r.mediaUserErrors.length) throw new Error(`${handle} media: ${JSON.stringify(r.mediaUserErrors)}`);
  console.log(`  + ${handle}: added ${media.map((m) => m.alt).join(', ')}`);
}

console.log(`Populating products on ${STORE}\n`);
console.log('1/2 Ensure X2 CPL');
ensureX2();
console.log('2/2 Attach filter imagery');
for (const handle of Object.keys(MEDIA)) addMedia(handle);
console.log('\nDone.');
