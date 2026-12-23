# Browser startup dependencies

Pinned same-origin copies keep the access screen independent of the authentication SDK CDN. Source files are unmodified; licenses are stored alongside them.

- `supabase-2.57.4.js`: https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/dist/umd/supabase.js (MIT, `supabase-LICENSE`). Same version previously loaded from CDN.
- `abortcontroller-1.7.8.js`: https://cdn.jsdelivr.net/npm/abortcontroller-polyfill@1.7.8/dist/polyfill-patch-fetch.js (MIT, `abortcontroller-LICENSE`). Preserves native implementations; provides cancellation rejection for older WebViews. On those engines the underlying network request may continue after cancellation, so it must not be used to retry mutations automatically.

`tests/zebra-startup-ui.cjs` uses the real vendored SDK with absent older-engine APIs, blocked external resources and an unavailable assistant module. These are compatibility simulations, not a physical Zebra device test.

## Label printing

`bwip-datamatrix-4.11.4.js` bundles only the Data Matrix encoder and SVG drawing interface from `@bwip-js/browser@4.11.4`. Its same-origin URL allows the label editor to generate the symbol without sending product codes to another service. The license notices are in `bwip-datamatrix-LICENSE`.

The bundle exports `labelDataMatrix.svg(value)`. Its entry module imports `datamatrix` and `drawingSVG` from `@bwip-js/browser` and uses these options:

```js
import { datamatrix, drawingSVG } from '@bwip-js/browser';

export function svg(value) {
    const unicode = /[^\x00-\x7F]/.test(value);
    return datamatrix({
        text: unicode ? '^ECI000026' + value.replace(/\^/g, '^^') : value,
        parsefnc: unicode,
        format: 'square',
        scale: 1,
        padding: 4,
        backgroundcolor: 'FFFFFF',
    }, drawingSVG());
}
```

Build the entry module with esbuild 0.27.1 using `--bundle --minify --target=es2017 --format=iife --global-name=labelDataMatrix`.

`tests/label-datamatrix.cjs` uses Chromium, `jsbarcode`, `qrcode-generator`, `zxing-wasm` and `pdftoppm` to decode symbols from both the preview and the print PDF.
