#!/usr/bin/env node
/**
 * Downloads the 4 no-vignetting section images from Figma, uploads them to
 * the Shopify Files library, then sets the `x4page.vignette_image` metafield
 * on each mount-type product so sections/no-vignetting.liquid can read them.
 *
 * Run: node scripts/seed-vig-images.mjs
 *
 * Requires the same `shopify store auth` token as seed.mjs.
 */

import { execFileSync, execSync } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const HERE    = dirname(fileURLToPath(import.meta.url));
const GQL_DIR = join(HERE, 'graphql');
const STORE   = process.env.SHOPIFY_FLAG_STORE || 'rough-sketch-woybxotn.myshopify.com';
const API_VER = process.env.SHOPIFY_API_VERSION || '2026-04';
const NS      = 'x4page';

/* ── Images to upload ─────────────────────────────────────────────────── */
// Each entry: { handle, label, filename, url, metafield? }
// `metafield` defaults to 'vignette_image' if omitted.
// All URLs are pure image-fill assets from Figma (no text overlay).
const IMAGES = [
  {
    handle:   'x4-cpl',
    label:    'Threaded — no vignetting harbor shot',
    filename: 'nv-threaded.jpg',
    url:      'https://www.figma.com/api/mcp/asset/0c4a8103-71ac-4ddc-90ef-cc462c6f9a18',
  },
  {
    handle:   'x4-cpl-magnetic',
    label:    'Magnetic — no vignetting mountain landscape',
    filename: 'nv-magnetic.jpg',
    url:      'https://www.figma.com/api/mcp/asset/5a781657-4bf2-4fc4-9661-5c5eab0157d0',
  },
  {
    // Local theme asset provided by user — contains lenses + compat cards baked in
    handle:    'x4-cpl-photo-dropin',
    label:     'Photo Drop-In — lenses with compat cards',
    filename:  'Group_4.png',
    localPath: join(HERE, '..', 'assets', 'Group_4.png'),
    mimeType:  'image/png',
  },
  {
    // DFM sprite sheet for Cinema Drop-In (node 29:2179) — 6-item horizontal sprite
    handle:    'x4-cpl-cinema-dropin',
    label:     'Cinema Drop-In — DFM product sprite sheet',
    filename:  'dfm-sprite.jpg',
    url:       'https://www.figma.com/api/mcp/asset/afa7774b-e16a-428b-b193-28aa417f1d55',
    metafield: 'vig_dfm_sprite',
  },
];

/* ── Shopify GraphQL helper (mirrors seed.mjs) ────────────────────────── */
function gql(file, variables) {
  const args = [
    'store', 'execute',
    '--store', STORE,
    '--version', API_VER,
    '--query-file', join(GQL_DIR, file),
    '--variables', JSON.stringify(variables ?? {}),
    '--allow-mutations',
    '--json',
  ];
  let out;
  try {
    out = execFileSync('shopify', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    const detail = `${e.stdout || ''}${e.stderr || ''}`.trim();
    throw new Error(`shopify store execute failed (${file}):\n${detail || e.message}`);
  }
  const json = JSON.parse(out);
  if (json.errors) throw new Error(`GraphQL errors (${file}):\n${JSON.stringify(json.errors, null, 2)}`);
  return json.data || json;
}

function assertNoErrors(label, payload) {
  const ue = payload && payload.userErrors;
  if (ue && ue.length) throw new Error(`${label} userErrors:\n${JSON.stringify(ue, null, 2)}`);
}

/* ── Product GID lookup ───────────────────────────────────────────────── */
function getProductGid(handle) {
  const data = gql('productByHandle.graphql', { identifier: { handle } });
  const p = data.productByIdentifier;
  if (!p) throw new Error(`Product not found: ${handle}`);
  return p.id;
}

/* ── Step 1: resolve local path (download from URL if no localPath) ───── */
function resolveLocalPath(img) {
  if (img.localPath) {
    if (!existsSync(img.localPath)) throw new Error(`Local file not found: ${img.localPath}`);
    console.log(`  → using local file ${img.filename}`);
    return { path: img.localPath, isTemp: false };
  }
  const dest = join(tmpdir(), img.filename);
  console.log(`  → downloading ${img.filename} …`);
  execSync(`curl -sL -o "${dest}" "${img.url}"`, { stdio: 'inherit' });
  if (!existsSync(dest)) throw new Error(`Download failed: ${dest}`);
  return { path: dest, isTemp: true };
}

/* ── Step 2: Shopify staged upload ────────────────────────────────────── */
function stageUpload(filename, mimeType) {
  const data = gql('stagedUploadsCreate.graphql', {
    input: [{
      filename,
      mimeType:   mimeType || 'image/jpeg',
      httpMethod: 'PUT',
      resource:   'FILE',
    }],
  });
  assertNoErrors('stagedUploadsCreate', data.stagedUploadsCreate);
  const target = data.stagedUploadsCreate.stagedTargets[0];
  if (!target) throw new Error('stagedUploadsCreate returned no targets');
  return target; // { url, resourceUrl, parameters }
}

/* ── Step 3: PUT file bytes to S3 ─────────────────────────────────────── */
function putToS3(localPath, target) {
  const { url } = target;
  console.log(`  → uploading to S3 …`);
  // Build any extra headers from parameters (usually Content-Type etc.)
  const headerArgs = (target.parameters || [])
    .filter((p) => p.name.toLowerCase().startsWith('content-') || p.name === 'x-goog-content-length-range')
    .map((p) => `-H "${p.name}: ${p.value}"`)
    .join(' ');
  execSync(`curl -sS -X PUT ${headerArgs} --upload-file "${localPath}" "${url}"`, { stdio: 'pipe' });
}

/* ── Step 4: fileCreate in Shopify Files ──────────────────────────────── */
function createShopifyFile(resourceUrl, alt) {
  const data = gql('fileCreate.graphql', {
    files: [{
      originalSource: resourceUrl,
      contentType:    'IMAGE',
      alt,
    }],
  });
  assertNoErrors('fileCreate', data.fileCreate);
  const file = data.fileCreate.files[0];
  if (!file) throw new Error('fileCreate returned no files');
  console.log(`  → file created: ${file.id}`);
  return file.id; // e.g. gid://shopify/MediaImage/1234567890
}

/* ── Step 5: set a file_reference metafield on a product ──────────────── */
function setFileMetafield(productGid, fileGid, key) {
  const data = gql('metafieldsSet.graphql', {
    metafields: [{
      ownerId:   productGid,
      namespace: NS,
      key,
      type:      'file_reference',
      value:     fileGid,
    }],
  });
  assertNoErrors(`metafieldsSet(${key})`, data.metafieldsSet);
}

/* ── Main ──────────────────────────────────────────────────────────────── */
async function main() {
  console.log(`\nUploading no-vignetting images → ${STORE}\n`);

  // ONLY_HANDLE env var limits the run to one product (e.g. ONLY_HANDLE=x4-cpl-photo-dropin)
  const onlyHandle = process.env.ONLY_HANDLE;

  for (const img of IMAGES) {
    if (onlyHandle && img.handle !== onlyHandle) continue;
    console.log(`\n[${img.handle}]`);

    // 1. Product GID
    const productGid = getProductGid(img.handle);

    // 2. Resolve local file (download from URL or use localPath directly)
    const { path: filePath, isTemp } = resolveLocalPath(img);

    try {
      // 3. Staged upload (pass mimeType for non-JPEG files)
      const target = stageUpload(img.filename, img.mimeType);

      // 4. PUT to S3
      putToS3(filePath, target);

      // 5. Create file in Shopify
      const fileGid = createShopifyFile(target.resourceUrl, img.label);

      // 6. Link to product metafield (default: vignette_image)
      const metafieldKey = img.metafield || 'vignette_image';
      setFileMetafield(productGid, fileGid, metafieldKey);

      console.log(`  ✓ ${metafieldKey} set on ${img.handle}`);
    } finally {
      // Only delete temp files (not user-provided local files)
      if (isTemp) { try { unlinkSync(filePath); } catch {} }
    }
  }

  console.log('\nDone — all images uploaded and linked.\n');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
