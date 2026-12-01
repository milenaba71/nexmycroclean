# Browser startup dependencies

Pinned same-origin copies keep the access screen independent of the authentication SDK CDN. Source files are unmodified; licenses are stored alongside them.

- `supabase-2.57.4.js`: https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/dist/umd/supabase.js (MIT, `supabase-LICENSE`). Same version previously loaded from CDN.
- `abortcontroller-1.7.8.js`: https://cdn.jsdelivr.net/npm/abortcontroller-polyfill@1.7.8/dist/polyfill-patch-fetch.js (MIT, `abortcontroller-LICENSE`). Preserves native implementations; provides cancellation rejection for older WebViews. On those engines the underlying network request may continue after cancellation, so it must not be used to retry mutations automatically.

`tests/zebra-startup-ui.cjs` uses the real vendored SDK with absent older-engine APIs, blocked external resources and an unavailable assistant module. These are compatibility simulations, not a physical Zebra device test.
