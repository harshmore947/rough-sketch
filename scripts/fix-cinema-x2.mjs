#!/usr/bin/env node
/**
 * One-shot, idempotent migration for the live store:
 *   1. Set the X2 CPL product's filter type to "Threaded".
 *   2. Replace the Cinema Drop-in product's stand-in imagery with the real
 *      Cinema DFM drop-in shots (X4 CPL / Dark CPL alt-tagged so the storefront
 *      keeps switching the photo by selected filter type).
 *
 * Run: node scripts/fix-cinema-x2.mjs   (DRY_RUN=1 to preview)
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const GQL = join(HERE, 'graphql');
const STORE = process.env.SHOPIFY_FLAG_STORE || 'rough-sketch-woybxotn.myshopify.com';
const VER = process.env.SHOPIFY_API_VERSION || '2026-04';
const CDN = 'https://cdn.shopify.com/s/files/1/1804/8663';

// handle -> productType
const TYPE = { 'x2-cpl': 'Threaded' };

// handle -> desired [ [imageUrl, altType], ... ]; media not matching these
// alts are left alone, stale alts (same tag, different image) are replaced.
const CINEMA = 'x4-cpl-cinema-dropin';
const MEDIA = {
  [CINEMA]: [
    [`${CDN}/products/CINEMA-DFM-FILTERS-1-5.jpg`, 'X4 CPL'],
    [`${CDN}/products/CINEMA-DFM-FILTERS-1-8.jpg`, 'Dark CPL'],
  ],
};

function gql(file, variables, mutate) {
  if (process.env.DRY_RUN) { console.log(`  (dry) ${file} ${JSON.stringify(variables)}`); return {}; }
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

function setType(handle, type) {
  const prod = lookup(handle);
  if (!prod) { console.warn(`  ! ${handle} not found`); return; }
  if ((prod.productType || '') === type) { console.log(`  = ${handle} type already "${type}"`); return; }
  const d = gql('productUpdate.graphql', { product: { id: prod.id, productType: type } }, true);
  const r = d.productUpdate;
  if (r.userErrors && r.userErrors.length) throw new Error(`${handle} type: ${JSON.stringify(r.userErrors)}`);
  console.log(`  + ${handle} type "${prod.productType || '(none)'}" -> "${r.product.productType}"`);
}

function replaceMedia(handle) {
  const prod = lookup(handle);
  if (!prod) { console.warn(`  ! ${handle} not found`); return; }
  const want = MEDIA[handle] || [];
  const wantAlts = new Set(want.map(([, alt]) => alt));
  // Delete any existing media whose alt we are about to (re)populate.
  const stale = (prod.media?.nodes || []).filter((m) => m.id && wantAlts.has((m.alt || '').trim()));
  if (stale.length) {
    const d = gql('productDeleteMedia.graphql', { productId: prod.id, mediaIds: stale.map((m) => m.id) }, true);
    const r = d.productDeleteMedia;
    if (r.mediaUserErrors && r.mediaUserErrors.length) throw new Error(`${handle} delete: ${JSON.stringify(r.mediaUserErrors)}`);
    console.log(`  - ${handle}: removed ${stale.map((m) => m.alt).join(', ')}`);
  }
  const media = want.map(([originalSource, alt]) => ({ originalSource, alt, mediaContentType: 'IMAGE' }));
  const d = gql('productCreateMedia.graphql', { productId: prod.id, media }, true);
  const r = d.productCreateMedia;
  if (r.mediaUserErrors && r.mediaUserErrors.length) throw new Error(`${handle} media: ${JSON.stringify(r.mediaUserErrors)}`);
  console.log(`  + ${handle}: added ${media.map((m) => m.alt).join(', ')}`);
}

console.log(`Migrating products on ${STORE}\n`);
console.log('1/2 Set X2 CPL filter type');
for (const [handle, type] of Object.entries(TYPE)) setType(handle, type);
console.log('2/2 Replace Cinema Drop-in imagery');
for (const handle of Object.keys(MEDIA)) replaceMedia(handle);
console.log('\nDone.');
