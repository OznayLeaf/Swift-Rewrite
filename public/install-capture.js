/*
 * Capture Chromium's one-shot install event before React mounts (27.4). This is
 * an external file, not inline, so the strict CSP keeps `script-src 'self'`.
 */
(function () {
    window.__swiftInstalled = false;

    window.addEventListener('beforeinstallprompt', function (event) {
        // Keep the browser's mini-infobar away; the Home button replaces it.
        event.preventDefault();
        window.__swiftInstall = event;
    });

    window.addEventListener('appinstalled', function () {
        window.__swiftInstalled = true;
        window.__swiftInstall = null;
    });
})();
