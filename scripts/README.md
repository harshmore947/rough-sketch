# X4 storefront data (data-as-code)

This folder seeds the store's **products** and the X4 CPL landing-page **content**
(stored as product metafields + metaobjects) directly from version-controlled files,
using the Shopify CLI's `shopify store execute` against the Admin GraphQL API.

Nothing here is uploaded to the theme — `scripts/` is excluded in `.shopifyignore`.

## Layout

```
scripts/
  products/   x4-cpl.json, x4-nd.json, x4-uv.json   # commerce data (options, variants, prices)
  content/    x4-cpl.content.json                    # marketing copy + structured lists
  graphql/    *.graphql                              # Admin API operations
  seed.mjs    # idempotent runner (Node 18+, no dependencies)
```

The metaobject and product-metafield **definitions** (the schema) live as code at the
top of `seed.mjs`. The **values** live in `products/` and `content/`.

## One-time auth

```bash
shopify store auth --store rough-sketch-woybxotn.myshopify.com \
  --scopes write_products,read_products,write_metaobjects,read_metaobjects,write_metaobject_definitions,read_metaobject_definitions,write_publications,read_publications,write_files,read_files
```

## Seed / re-seed

```bash
node scripts/seed.mjs
# or target another store:
SHOPIFY_FLAG_STORE=other.myshopify.com node scripts/seed.mjs
```

Every step upserts by handle, so re-running updates in place — it never duplicates.

## Verify

```bash
shopify store execute --store rough-sketch-woybxotn.myshopify.com \
  --query-file scripts/graphql/productByHandle.graphql \
  --variables '{"identifier":{"handle":"x4-cpl"}}' --json
```

## Images

Image fields (`file_reference`) are intentionally left empty — the theme sections render
placeholders until real photos exist. To attach images later, upload them in Admin (or via
`fileCreate`) and set the corresponding metafield / metaobject field; no theme change needed.

## How the theme reads this

The product template `templates/product.x4-cpl.json` is assigned automatically
(`templateSuffix: "x4-cpl"` is set during seeding). Each landing-page section reads
`product.metafields.x4page.*` with section-setting fallbacks, so it still renders before seeding.

Note: the metafield namespace is `x4page` (Shopify requires namespaces of 3+ characters,
so plain `x4` is not allowed). The metaobject definition types remain `x4_*`.
