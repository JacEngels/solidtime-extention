import { initializeWordPress } from "./utils/wordpress";

// WordPress sites can be on any domain: only acts when the page has an admin bar
export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  runAt: "document_idle",
  main() {
    if (document.getElementById("wp-admin-bar-top-secondary")) {
      initializeWordPress();
      return;
    }
    // Some themes print the admin bar late in the footer
    const observer = new MutationObserver(() => {
      if (document.getElementById("wp-admin-bar-top-secondary")) {
        observer.disconnect();
        initializeWordPress();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.setTimeout(() => observer.disconnect(), 10_000);
  },
});
