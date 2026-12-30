import { defineConfig } from "wxt";

// A separate constant because WXT's manifest types don't include
// data_collection_permissions yet
const gecko = {
  id: "hello@solidtime.io",
  data_collection_permissions: {
    required: [
      "personallyIdentifyingInfo",
      "authenticationInfo",
      "websiteContent",
    ],
    optional: ["technicalAndInteraction"],
  },
};

// Public key of our Chrome Web Store item, so unpacked installs get the same
// extension ID (kaddanaoemaphbbakjlkdacppmdmghhi) as the store version and with it one
// OAuth redirect URL: https://kaddanaoemaphbbakjlkdacppmdmghhi.chromiumapp.org/
// Only the public half: nothing is signed with it. Left out of store builds
// (STORE_BUILD=1), where the Chrome Web Store assigns the ID.
const chromeKey =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAogB9Seez+yB5OigaKPEmQTD09/vLmFMVeb8u8oZd7a4of4hy0MJWKCslpITy01kdrHSS0Fplo43BiiJXdiluZKPbfAuR1iaW+qD4ZDB8HrHOASwM7bCGQcxNtMCcQTUMN6u2hI1H/+/1xvGSyK8Pjk142CsFDNpWHL47JYR9ITE3nVbjb3VzpWSCc/5I2g3KvUiehifIitOIqlEayTxW2ZGGj2+9GNIbwRuUJZww1Remars3emd8KkjS7tQgDFaH5BCZZu5aEAnl6Rpp4JZY2QC7Ig8LqhQeifQ9xn4rmbRC29CjyN2yBP5kf16mkKv97QdAQkm6hr+vm4jQycnKYwIDAQAB";

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ["@wxt-dev/module-vue"],
  manifest: ({ browser }) => ({
    ...(browser === "chrome" && !process.env.STORE_BUILD
      ? { key: chromeKey }
      : {}),
    permissions: ["storage", "identity"],
    host_permissions: ["<all_urls>"],
    name: "Solidtime (Loeihard)",
    description:
      "Time tracking with solidtime from Linear, Jira, Plane and the WordPress admin bar",
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
    browser_specific_settings: { gecko },
  }),
  webExt: {
    disabled: false,
  },
});
