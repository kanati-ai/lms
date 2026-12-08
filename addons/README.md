# This site's add-ons

Add-ons for one site live here, one folder each:

```
addons/
  shareable-badges/
    addon.json      the description file
    src/index.ts    its entry file (server code)
    src/screens.tsx its screens, when it adds a page or a dashboard panel
```

They are built into the site when it is installed or updated; a running site never fetches code. Every add-on is switched off until an administrator switches it on in Settings, Add-ons.

The product itself keeps this folder empty: everything in it but this file is ignored by the product's repository, and the guided update never counts it as a change to the product.

- The description file: `docs/add-ons/description-file.md`
- What an add-on's code is handed: `docs/add-ons/interface.md`
- How add-ons work on a site: `docs/features/add-ons.md`
