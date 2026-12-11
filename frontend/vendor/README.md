# Vendored libraries

| File | What | Licence |
|---|---|---|
| `three.min.js` | [three.js](https://threejs.org/) r187 (npm `three@0.187.0`), only the parts listed in `scripts/three-entry.js`, bundled and minified with esbuild | MIT, see `three.LICENSE` |

The site's Content Security Policy allows scripts from this origin only, so libraries are served from here rather than a CDN.

Rebuild from the repository root:

```bash
npm install --no-save three@0.187.0 esbuild
npx esbuild scripts/three-entry.js --bundle --format=esm --minify --legal-comments=eof --outfile=frontend/vendor/three.min.js
```

When `frontend/js/critics3d.js` imports something new from three.js, add it to `scripts/three-entry.js` and rebuild.
