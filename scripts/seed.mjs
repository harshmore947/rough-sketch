#!/usr/bin/env node
/**
 * Seeds the X4 storefront data as code.
 *
 * Pipeline (all idempotent — safe to re-run):
 *   1. Create metaobject definitions (structured, repeating content).
 *   2. Create product metafield definitions (namespace `x4page`).
 *   3. Upsert products + variant matrix from scripts/products/*.json (productSet, by handle).
 *   4. Publish products to the Online Store channel.
 *   5. Upsert content metaobjects from scripts/content/*.content.json.
 *   6. Link content onto the flagship product via metafieldsSet.
 *
 * Prerequisite (run once):
 *   shopify store auth --store <STORE> --scopes \
 *     write_products,read_products,write_metaobjects,read_metaobjects,\
 *     write_metaobject_definitions,read_metaobject_definitions,\
 *     write_publications,read_publications,write_files,read_files
 *
 * Run:
 *   node scripts/seed.mjs
 *   SHOPIFY_FLAG_STORE=other.myshopify.com node scripts/seed.mjs
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const GQL_DIR = join(HERE, 'graphql');
const STORE = process.env.SHOPIFY_FLAG_STORE || 'rough-sketch-woybxotn.myshopify.com';
const API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-04';
const NAMESPACE = 'x4page';
const FLAGSHIP_HANDLE = 'x4-cpl';

/* ------------------------------------------------------------------ */
/* Schema-as-code: metaobject + product-metafield definitions          */
/* ------------------------------------------------------------------ */

const METAOBJECT_DEFS = [
  {
    type: 'x4_feature_card',
    name: 'X4 feature card',
    fields: [
      { key: 'label', name: 'Label', type: 'single_line_text_field' },
      { key: 'caption', name: 'Caption', type: 'single_line_text_field' },
      { key: 'accent', name: 'Accent', type: 'boolean' },
      { key: 'image', name: 'Image', type: 'file_reference' },
    ],
  },
  {
    type: 'x4_accordion_row',
    name: 'X4 accordion row',
    fields: [
      { key: 'heading', name: 'Heading', type: 'single_line_text_field' },
      { key: 'content', name: 'Content', type: 'multi_line_text_field' },
      { key: 'open', name: 'Open by default', type: 'boolean' },
    ],
  },
  {
    type: 'x4_trust_badge',
    name: 'X4 trust badge',
    fields: [
      { key: 'label', name: 'Label', type: 'single_line_text_field' },
      { key: 'caption', name: 'Caption', type: 'single_line_text_field' },
      { key: 'image', name: 'Image', type: 'file_reference' },
    ],
  },
  {
    type: 'x4_step',
    name: 'X4 step',
    fields: [
      { key: 'title', name: 'Title', type: 'single_line_text_field' },
      { key: 'text', name: 'Text', type: 'single_line_text_field' },
    ],
  },
  {
    type: 'x4_chart_card',
    name: 'X4 chart card',
    fields: [
      { key: 'title', name: 'Title', type: 'single_line_text_field' },
      { key: 'chart_type', name: 'Chart type', type: 'single_line_text_field' },
      { key: 'data', name: 'Data', type: 'multi_line_text_field' },
      { key: 'image', name: 'Image', type: 'file_reference' },
    ],
  },
  {
    type: 'x4_testimonial',
    name: 'X4 testimonial',
    fields: [
      { key: 'name', name: 'Name', type: 'single_line_text_field' },
      { key: 'role', name: 'Role', type: 'single_line_text_field' },
      { key: 'quote', name: 'Quote', type: 'single_line_text_field' },
      { key: 'portrait', name: 'Portrait', type: 'file_reference' },
    ],
  },
];

// Product metafield definitions. `ref` points at a metaobject type for
// `list.metaobject_reference` validations (resolved to a GID at runtime).
const METAFIELD_DEFS = [
  { key: 'hero_badge', name: 'Hero badge', type: 'single_line_text_field' },
  { key: 'hero_subtitle', name: 'Hero subtitle', type: 'multi_line_text_field' },
  { key: 'feature_heading', name: 'Feature heading', type: 'single_line_text_field' },
  { key: 'feature_cards', name: 'Feature cards', type: 'list.metaobject_reference', ref: 'x4_feature_card' },
  { key: 'accordion', name: 'Accordion rows', type: 'list.metaobject_reference', ref: 'x4_accordion_row' },
  { key: 'trust_badges', name: 'Trust badges', type: 'list.metaobject_reference', ref: 'x4_trust_badge' },
  { key: 'vignette_heading', name: 'Vignette heading', type: 'single_line_text_field' },
  { key: 'vignette_body', name: 'Vignette body', type: 'multi_line_text_field' },
  { key: 'vignette_image', name: 'Vignette image', type: 'file_reference' },
  { key: 'angle_heading', name: 'Angle heading', type: 'single_line_text_field' },
  { key: 'angle_dial_image', name: 'Angle dial image', type: 'file_reference' },
  { key: 'angle_steps', name: 'Angle steps', type: 'list.metaobject_reference', ref: 'x4_step' },
  { key: 'polarization_heading', name: 'Polarization heading', type: 'single_line_text_field' },
  { key: 'polarization_caption', name: 'Polarization caption', type: 'single_line_text_field' },
  { key: 'polarization_before', name: 'Polarization before image', type: 'file_reference' },
  { key: 'polarization_after', name: 'Polarization after image', type: 'file_reference' },
  { key: 'fullbleed_image', name: 'Full-bleed image', type: 'file_reference' },
  { key: 'charts_heading', name: 'Charts heading', type: 'single_line_text_field' },
  { key: 'charts_subtext', name: 'Charts subtext', type: 'multi_line_text_field' },
  { key: 'chart_cards', name: 'Chart cards', type: 'list.metaobject_reference', ref: 'x4_chart_card' },
  { key: 'durability_heading', name: 'Durability heading', type: 'single_line_text_field' },
  { key: 'durability_label_before', name: 'Durability before label', type: 'single_line_text_field' },
  { key: 'durability_label_after', name: 'Durability after label', type: 'single_line_text_field' },
  { key: 'durability_before', name: 'Durability before image', type: 'file_reference' },
  { key: 'durability_after', name: 'Durability after image', type: 'file_reference' },
  { key: 'testimonials_heading', name: 'Testimonials heading', type: 'single_line_text_field' },
  { key: 'testimonials', name: 'Testimonials', type: 'list.metaobject_reference', ref: 'x4_testimonial' },
  { key: 'quote_text', name: 'Quote text', type: 'multi_line_text_field' },
  { key: 'quote_attribution', name: 'Quote attribution', type: 'single_line_text_field' },
  { key: 'quote_image', name: 'Quote image', type: 'file_reference' },
  { key: 'kit_heading', name: 'Kit heading', type: 'single_line_text_field' },
  { key: 'kit_products', name: 'Kit products', type: 'list.product_reference' },
  { key: 'tradein_heading', name: 'Trade-in heading', type: 'single_line_text_field' },
  { key: 'tradein_body', name: 'Trade-in body', type: 'multi_line_text_field' },
  { key: 'mount_label', name: 'Mount label', type: 'single_line_text_field' },
  { key: 'mount_types', name: 'Mount types', type: 'list.product_reference' },
  /* Per-mount vignetting section */
  { key: 'vig_heading',        name: 'Vignette heading (black)',     type: 'single_line_text_field' },
  { key: 'vig_heading_accent', name: 'Vignette heading accent (red)', type: 'single_line_text_field' },
  { key: 'vig_body',           name: 'Vignette body paragraph 1',    type: 'multi_line_text_field' },
  { key: 'vig_body_extra',     name: 'Vignette body paragraph 2',    type: 'multi_line_text_field' },
  { key: 'vig_exception',      name: 'Vignette exception text',      type: 'single_line_text_field' },
  { key: 'vig_image_radius',   name: 'Vignette image border-radius', type: 'single_line_text_field' },
  { key: 'vig_compat_1_title', name: 'Compat card 1 title',         type: 'single_line_text_field' },
  { key: 'vig_compat_1_body',  name: 'Compat card 1 body',          type: 'multi_line_text_field' },
  { key: 'vig_compat_2_title', name: 'Compat card 2 title',         type: 'single_line_text_field' },
  { key: 'vig_compat_2_body',  name: 'Compat card 2 body',          type: 'multi_line_text_field' },
  { key: 'vig_cta_1_label',     name: 'Vignette CTA 1 label',        type: 'single_line_text_field' },
  { key: 'vig_cta_1_url',       name: 'Vignette CTA 1 URL',          type: 'url' },
  { key: 'vig_cta_2_label',     name: 'Vignette CTA 2 label',        type: 'single_line_text_field' },
  { key: 'vig_cta_2_url',       name: 'Vignette CTA 2 URL',          type: 'url' },
  { key: 'vig_dfm_products',    name: 'DFM products (carousel)',      type: 'list.product_reference' },
  { key: 'vig_heading_subtitle', name: 'Vignette heading subtitle',   type: 'single_line_text_field' },
  { key: 'vig_dfm_sprite',       name: 'DFM sprite image',            type: 'file_reference' },
];

// Mount-type products, in tab order (Filter type + Filter size are variants).
const MOUNT_ORDER = ['x4-cpl', 'x4-cpl-magnetic', 'x4-cpl-photo-dropin', 'x4-cpl-cinema-dropin'];

// Maps each content list to its metaobject type, target metafield, and field shape.
const CONTENT_LISTS = [
  {
    name: 'featureCards', type: 'x4_feature_card', metafield: 'feature_cards',
    toFields: (it) => [
      { key: 'label', value: it.label },
      { key: 'caption', value: it.caption },
      { key: 'accent', value: String(Boolean(it.accent)) },
    ],
  },
  {
    name: 'accordion', type: 'x4_accordion_row', metafield: 'accordion',
    toFields: (it) => [
      { key: 'heading', value: it.heading },
      { key: 'content', value: it.content },
      { key: 'open', value: String(Boolean(it.open)) },
    ],
  },
  {
    name: 'trustBadges', type: 'x4_trust_badge', metafield: 'trust_badges',
    toFields: (it) => [
      { key: 'label', value: it.label },
      { key: 'caption', value: it.caption },
    ],
  },
  {
    name: 'steps', type: 'x4_step', metafield: 'angle_steps',
    toFields: (it) => [
      { key: 'title', value: it.title },
      { key: 'text', value: it.text },
    ],
  },
  {
    name: 'chartCards', type: 'x4_chart_card', metafield: 'chart_cards',
    toFields: (it) => [
      { key: 'title', value: it.title },
      { key: 'chart_type', value: it.chart_type },
      { key: 'data', value: it.data },
    ],
  },
  {
    name: 'testimonials', type: 'x4_testimonial', metafield: 'testimonials',
    toFields: (it) => [
      { key: 'name', value: it.name },
      { key: 'role', value: it.role },
      { key: 'quote', value: it.quote },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

// When DRY_RUN is set, return realistic stubs instead of calling the store.
// Lets you preview the full plan (and verify variant counts) without auth.
function dryRun(file, variables) {
  const op = file.replace('.graphql', '');
  switch (op) {
    case 'metaobjectDefinitionCreate':
      return { metaobjectDefinitionCreate: { metaobjectDefinition: { id: 'gid://dry/MetaobjectDefinition/' + variables.definition.type, type: variables.definition.type }, userErrors: [] } };
    case 'metaobjectDefinitionByType':
      return { metaobjectDefinitionByType: { id: 'gid://dry/MetaobjectDefinition/' + variables.type } };
    case 'metafieldDefinitionCreate':
      return { metafieldDefinitionCreate: { createdDefinition: { id: 'gid://dry/MetafieldDefinition/' + variables.definition.key }, userErrors: [] } };
    case 'productSet':
      return { productSet: { product: { id: 'gid://dry/Product/' + variables.input.handle, handle: variables.input.handle, status: variables.input.status, templateSuffix: variables.input.templateSuffix, variantsCount: { count: variables.input.variants.length } }, userErrors: [] } };
    case 'publications':
      return { publications: { nodes: [{ id: 'gid://dry/Publication/online-store', name: 'Online Store' }] } };
    case 'publishablePublish':
      return { publishablePublish: { publishable: { id: variables.id }, userErrors: [] } };
    case 'metaobjectUpsert':
      return { metaobjectUpsert: { metaobject: { id: 'gid://dry/Metaobject/' + variables.handle.handle, handle: variables.handle.handle, type: variables.handle.type }, userErrors: [] } };
    case 'metafieldsSet':
      return { metafieldsSet: { metafields: variables.metafields.map((m) => ({ id: 'gid://dry/Metafield/' + m.key, namespace: m.namespace, key: m.key, type: m.type })), userErrors: [] } };
    default:
      return {};
  }
}

function gql(file, variables) {
  if (process.env.DRY_RUN) {
    return dryRun(file, variables);
  }
  const args = [
    'store', 'execute',
    '--store', STORE,
    '--version', API_VERSION,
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
  let json;
  try {
    json = JSON.parse(out);
  } catch {
    throw new Error(`Could not parse JSON response from ${file}:\n${out}`);
  }
  if (json.errors) {
    throw new Error(`GraphQL errors (${file}):\n${JSON.stringify(json.errors, null, 2)}`);
  }
  return json.data || json;
}

function compact(fields) {
  return fields.filter((f) => f.value !== undefined && f.value !== null && f.value !== '');
}

function isTaken(userErrors) {
  return (userErrors || []).some(
    (e) => e.code === 'TAKEN' || /taken|already exists|has already been taken/i.test(e.message || '')
  );
}

function assertNoErrors(label, payload) {
  const ue = payload && payload.userErrors;
  if (ue && ue.length) {
    throw new Error(`${label} userErrors:\n${JSON.stringify(ue, null, 2)}`);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/* ------------------------------------------------------------------ */
/* Steps                                                              */
/* ------------------------------------------------------------------ */

function ensureMetaobjectDefinitions() {
  const gidByType = {};
  for (const def of METAOBJECT_DEFS) {
    const data = gql('metaobjectDefinitionCreate.graphql', {
      definition: {
        type: def.type,
        name: def.name,
        fieldDefinitions: def.fields.map((f) => ({ key: f.key, name: f.name, type: f.type })),
      },
    });
    const res = data.metaobjectDefinitionCreate;
    if (res.metaobjectDefinition) {
      gidByType[def.type] = res.metaobjectDefinition.id;
      console.log(`  + metaobject definition ${def.type}`);
    } else if (isTaken(res.userErrors)) {
      const found = gql('metaobjectDefinitionByType.graphql', { type: def.type });
      gidByType[def.type] = found.metaobjectDefinitionByType.id;
      console.log(`  = metaobject definition ${def.type} (exists)`);
    } else {
      assertNoErrors(`metaobjectDefinitionCreate ${def.type}`, res);
    }
  }
  return gidByType;
}

function ensureMetafieldDefinitions(metaobjectGidByType) {
  for (const mf of METAFIELD_DEFS) {
    const definition = {
      name: mf.name,
      namespace: NAMESPACE,
      key: mf.key,
      type: mf.type,
      ownerType: 'PRODUCT',
    };
    if (mf.ref) {
      definition.validations = [
        { name: 'metaobject_definition_id', value: metaobjectGidByType[mf.ref] },
      ];
    }
    const data = gql('metafieldDefinitionCreate.graphql', { definition });
    const res = data.metafieldDefinitionCreate;
    if (res.createdDefinition) {
      console.log(`  + metafield definition ${NAMESPACE}.${mf.key}`);
    } else if (isTaken(res.userErrors)) {
      console.log(`  = metafield definition ${NAMESPACE}.${mf.key} (exists)`);
    } else {
      assertNoErrors(`metafieldDefinitionCreate ${mf.key}`, res);
    }
  }
}

function buildVariants(def) {
  // Mount products: explicit valid Filter type × Filter size combos.
  if (def.filterSizes) {
    const variants = [];
    for (const [type, sizes] of Object.entries(def.filterSizes)) {
      for (const size of sizes) {
        let price = Number(def.basePrice);
        if (def.priceByType && def.priceByType[type] != null) price += Number(def.priceByType[type]);
        if (def.priceBySize && def.priceBySize[size] != null) price += Number(def.priceBySize[size]);
        variants.push({
          optionValues: [
            { optionName: 'Filter type', name: type },
            { optionName: 'Filter size', name: size },
          ],
          price: price.toFixed(2),
        });
      }
    }
    return variants;
  }

  // Legacy full cross-product (companion products like x4-nd, x4-uv).
  let combos = [[]];
  for (const opt of def.options) {
    const next = [];
    for (const combo of combos) {
      for (const value of opt.values) {
        next.push([...combo, { optionName: opt.name, name: value }]);
      }
    }
    combos = next;
  }
  return combos.map((optionValues) => {
    const size = optionValues.find((o) => o.optionName === 'Size');
    let price = Number(def.basePrice);
    if (size && def.priceBySize && def.priceBySize[size.name] != null) {
      price = Number(def.priceBySize[size.name]);
    }
    return { optionValues, price: price.toFixed(2) };
  });
}

function upsertProduct(def) {
  const input = {
    handle: def.handle,
    title: def.title,
    descriptionHtml: def.descriptionHtml,
    vendor: def.vendor,
    productType: def.productType,
    status: def.status,
    tags: def.tags || [],
    productOptions: def.options.map((o, i) => ({
      name: o.name,
      position: i + 1,
      values: o.values.map((v) => ({ name: v })),
    })),
    variants: buildVariants(def),
  };
  if (def.templateSuffix) input.templateSuffix = def.templateSuffix;

  const data = gql('productSet.graphql', { identifier: { handle: def.handle }, input });
  const res = data.productSet;
  assertNoErrors(`productSet ${def.handle}`, res);
  console.log(`  ✓ product ${def.handle} (${res.product.variantsCount.count} variants)`);
  return res.product.id;
}

function getOnlineStorePublicationId() {
  const data = gql('publications.graphql', {});
  const nodes = (data.publications && data.publications.nodes) || [];
  const online = nodes.find((n) => /online store/i.test(n.name));
  return online ? online.id : null;
}

function publishProduct(productGid, publicationId) {
  if (!publicationId) return;
  const data = gql('publishablePublish.graphql', {
    id: productGid,
    input: [{ publicationId }],
  });
  assertNoErrors('publishablePublish', data.publishablePublish);
}

function seedContent(content, flagshipGid, productGidByHandle) {
  const metafields = [];

  // Scalars
  for (const [key, value] of Object.entries(content.scalars || {})) {
    const def = METAFIELD_DEFS.find((d) => d.key === key);
    if (!def) {
      console.warn(`  ! no metafield definition for scalar "${key}", skipping`);
      continue;
    }
    metafields.push({ ownerId: flagshipGid, namespace: NAMESPACE, key, type: def.type, value: String(value) });
  }

  // Metaobject lists
  for (const list of CONTENT_LISTS) {
    const items = content[list.name] || [];
    const gids = items.map((item) => {
      const data = gql('metaobjectUpsert.graphql', {
        handle: { type: list.type, handle: item.handle },
        metaobject: { fields: compact(list.toFields(item)) },
      });
      const res = data.metaobjectUpsert;
      assertNoErrors(`metaobjectUpsert ${list.type}/${item.handle}`, res);
      return res.metaobject.id;
    });
    console.log(`  ✓ ${list.name}: ${gids.length} metaobjects`);
    metafields.push({
      ownerId: flagshipGid, namespace: NAMESPACE, key: list.metafield,
      type: 'list.metaobject_reference', value: JSON.stringify(gids),
    });
  }

  // Product reference list (Complete your kit)
  const kitGids = (content.kitProductHandles || [])
    .map((h) => productGidByHandle[h])
    .filter(Boolean);
  metafields.push({
    ownerId: flagshipGid, namespace: NAMESPACE, key: 'kit_products',
    type: 'list.product_reference', value: JSON.stringify(kitGids),
  });

  // metafieldsSet accepts at most 25 metafields per call.
  const CHUNK = 25;
  for (let i = 0; i < metafields.length; i += CHUNK) {
    const batch = metafields.slice(i, i + CHUNK);
    const data = gql('metafieldsSet.graphql', { metafields: batch });
    assertNoErrors('metafieldsSet', data.metafieldsSet);
  }
  console.log(`  ✓ linked ${metafields.length} metafields onto ${FLAGSHIP_HANDLE}`);
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

/* Per-mount vignetting content — Figma nodes 24:209 / 24:901 / 24:1547 / 24:2166 */
const VIG_CONTENT = {
  'x4-cpl': {
    vig_heading:        'No vignetting down to 14mm on ultra-wide angle lenses.',
    vig_heading_accent: 'ultra-wide angle lenses.',
    vig_body:           'Mark II Mag Filters eliminate vignetting on ultra-wide lenses, delivering edge-to-edge clarity down to 14mm on full-frame cameras. Tested on Canon 14-35mm and Nikon 14-30mm. When stacking two filters, no vignetting down to 17mm.',
    vig_exception:      'Sony 16-35 2.8  ·  Sony 16-55  ·  Canon 24-105',
    vig_image_radius:   '24px',
  },
  'x4-cpl-magnetic': {
    vig_heading:        'No vignetting down to 14mm on ultra-wide angle lenses.',
    vig_heading_accent: 'ultra-wide angle lenses.',
    vig_body:           'Mark II Mag Filters eliminate vignetting on ultra-wide lenses, delivering edge-to-edge clarity down to 14mm on full-frame cameras. Tested on Canon 14-35mm and Nikon 14-30mm. When stacking two filters, no vignetting down to 17mm.',
    vig_body_extra:     'The slim Mark II Magnetic frame profile delivers the same 14mm vignetting-free performance — even with the adapter ring attached to the lens.',
    vig_exception:      'Sony 16-35 2.8  ·  Sony 16-55  ·  Canon 24-105',
    vig_image_radius:   '50px',
  },
  'x4-cpl-photo-dropin': {
    vig_heading:        'Designed to sit behind the lens. Vignetting eliminated entirely.',
    vig_heading_accent: 'Vignetting eliminated entirely.',
    vig_body:           'Photography Drop-In filters fit inside the EF-to-RF lens adapter — between the lens and the camera sensor. Because the filter sits behind the optical path, vignetting is physically impossible regardless of focal length, aperture, or filter thickness. Ultra-wide lenses, tilt-shift lenses, fisheyes — no exceptions.',
    vig_compat_1_title: 'RF Mount compatibility (camera bodies)',
    vig_compat_1_body:  'Canon R · R3 · R5 · R5 C · R5 Mark II · R6 · R6 Mark II · R7 · R8 · R10 · R50 · C70 · RED Komodo',
    vig_compat_2_title: 'EF Mount compatibility (lenses)',
    vig_compat_2_body:  'Compatible with any EF lens by Canon, Zeiss, Tamron, Sigma, Tokina, Samyang and more — via EF-RF adapter with drop-in filter slot.',
    vig_image_radius:   '25px',
  },
  'x4-cpl-cinema-dropin': {
    vig_heading:          'Built for the DFM. Mount Compatibility',
    vig_heading_accent:   'Built for the DFM.',
    vig_heading_subtitle: 'For PL Lenses',
    vig_body:             'Cinema Drop-In filters are engineered specifically for the Breakthrough DFM — Drop-In Filter Mount. The filter sits inside the DFM body between the lens and the camera sensor. Because it is behind the optical path, vignetting is physically eliminated regardless of focal length or aperture.',
    vig_body_extra:       'Swap between CPL, ND, Dark CPL, VND, Night Sky, IR and specialist filters without removing the lens. Each DFM body ships with one X4 Clear filter included.',
  },
};

function seedMountMetafields(defs, productGidByHandle) {
  const mountDefs = defs.filter((d) => d.mountLabel);
  const orderedGids = MOUNT_ORDER.map((h) => productGidByHandle[h]).filter(Boolean);
  const metafields = [];

  for (const def of mountDefs) {
    const gid = productGidByHandle[def.handle];
    if (!gid) continue;

    /* core mount metafields */
    metafields.push({ ownerId: gid, namespace: NAMESPACE, key: 'mount_label', type: 'single_line_text_field', value: def.mountLabel });
    metafields.push({ ownerId: gid, namespace: NAMESPACE, key: 'mount_types', type: 'list.product_reference', value: JSON.stringify(orderedGids) });
    if (def.subtitle) {
      metafields.push({ ownerId: gid, namespace: NAMESPACE, key: 'hero_subtitle', type: 'multi_line_text_field', value: def.subtitle });
    }

    /* per-mount vignetting content */
    const vig = VIG_CONTENT[def.handle];
    if (vig) {
      const typeMap = {
        vig_heading: 'single_line_text_field',     vig_heading_accent: 'single_line_text_field',
        vig_heading_subtitle: 'single_line_text_field',
        vig_body: 'multi_line_text_field',          vig_body_extra: 'multi_line_text_field',
        vig_exception: 'single_line_text_field',   vig_image_radius: 'single_line_text_field',
        vig_compat_1_title: 'single_line_text_field', vig_compat_1_body: 'multi_line_text_field',
        vig_compat_2_title: 'single_line_text_field', vig_compat_2_body: 'multi_line_text_field',
      };
      for (const [key, value] of Object.entries(vig)) {
        if (value && typeMap[key]) {
          metafields.push({ ownerId: gid, namespace: NAMESPACE, key, type: typeMap[key], value });
        }
      }
    }
  }

  for (let i = 0; i < metafields.length; i += 25) {
    const data = gql('metafieldsSet.graphql', { metafields: metafields.slice(i, i + 25) });
    assertNoErrors('metafieldsSet(mount)', data.metafieldsSet);
  }
  console.log(`  ✓ linked ${mountDefs.length} mount products (label + tabs + subtitle + vignetting content)`);
}

function main() {
  console.log(`Seeding ${STORE} (Admin API ${API_VERSION})\n`);

  console.log('1/7 Metaobject definitions');
  const metaobjectGidByType = ensureMetaobjectDefinitions();

  console.log('2/7 Metafield definitions');
  ensureMetafieldDefinitions(metaobjectGidByType);

  console.log('3/7 Products');
  const productDir = join(HERE, 'products');
  const defs = readdirSync(productDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(join(productDir, f)));
  const productGidByHandle = {};
  for (const def of defs) {
    productGidByHandle[def.handle] = upsertProduct(def);
  }

  console.log('4/7 Publish to Online Store');
  const publicationId = getOnlineStorePublicationId();
  if (!publicationId) {
    console.warn('  ! Online Store publication not found — publish products manually in Admin.');
  }
  for (const gid of Object.values(productGidByHandle)) {
    publishProduct(gid, publicationId);
  }
  if (publicationId) console.log(`  ✓ published ${Object.keys(productGidByHandle).length} products`);

  console.log('5/7 Mount-type tabs');
  seedMountMetafields(defs, productGidByHandle);

  console.log('6/7 + 7/7 Content metaobjects + metafields');
  const content = readJson(join(HERE, 'content', `${FLAGSHIP_HANDLE}.content.json`));
  const flagshipGid = productGidByHandle[FLAGSHIP_HANDLE];
  if (!flagshipGid) throw new Error(`Flagship product ${FLAGSHIP_HANDLE} was not created.`);
  seedContent(content, flagshipGid, productGidByHandle);

  console.log('\nDone. Re-run any time — every step upserts by handle.');
}

main();
