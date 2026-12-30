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

// Public key of the Loeihard build, so every unpacked install gets the same
// extension ID (hcicladbeofglkapdogcjenfblngbggf) and with it one OAuth
// redirect URL: https://hcicladbeofglkapdogcjenfblngbggf.chromiumapp.org/
// Only the public half: nothing is signed with it. Left out of store builds
// (STORE_BUILD=1), where the Chrome Web Store assigns the ID.
const chromeKey =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAyWrXMbAnQT0DacxHKiSpy0cavjaSG9Ni/RidXxDFmwnUfwNu1UV9tNFjKWWXwXBv2fGVQrmAObxpcb1renIsYZ/5lS0nX7eXL/TxwFfTFO/RVhyngfOFVNf/Bwwgv/mTl+bp3iyTr0va0NOYAaUDDkoyL2yQ5X4W9gdhV/VZXJk/bpnhRCHF5SfS3aNXXtsEwIpNL0fOSV2KcnwZxG9wXzK0Ert12atyOfkS7eB1nJt5Ub7zMokunoi99TS8Z5R15dxBqcjjo42narTDzIAIK8kz6UmaTJ2q9AkNlq/hHAIteoX8EgiOqBceDWhNiFwGTk9apJm5HtjBZN7gMjnkbwIDAQAB";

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
