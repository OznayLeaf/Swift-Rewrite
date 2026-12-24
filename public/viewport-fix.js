/*
 * Stable viewport height (Phase 11 follow-up, 2026-12-24).
 *
 * Mobile browsers resize the layout viewport when their URL bar shows or
 * hides while scrolling, which shifted the whole shell (tab bar, player
 * overlay, everything) up and down. CSS 100svh did not hold on the user's
 * Chrome (measured on device), so the height is pinned in JS instead:
 * captured once at load, re-applied only when the WIDTH has stably
 * changed (rotation, desktop resize — confirmed after a 250 ms debounce
 * so transient emulation/scale spikes cannot un-pin it). Height-only
 * changes (URL bar, keyboard) are ignored. Loaded synchronously in
 * <head> before first paint; the stylesheet's 100svh remains the
 * pre-JS fallback.
 */
(function () {
    var lastWidth = window.innerWidth;
    var timer = null;
    function apply() {
        var h = window.innerHeight + 'px';
        document.documentElement.style.height = h;
        // #root gets its own pin as well: RN-Web re-sizes it from Dimensions
        // on resize (measured: html stayed 844px while #root grew to the
        // new viewport). !important beats RN-Web's inline height.
        var pin = document.getElementById('swift-viewport-pin');
        if (!pin) {
            pin = document.createElement('style');
            pin.id = 'swift-viewport-pin';
            document.head.appendChild(pin);
        }
        pin.textContent = 'body,#root{height:' + h + ' !important}';
    }
    function maybeApply() {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(function () {
            timer = null;
            if (window.innerWidth !== lastWidth) {
                lastWidth = window.innerWidth;
                apply();
            }
        }, 250);
    }
    apply();
    window.addEventListener('resize', maybeApply);
    window.addEventListener('orientationchange', maybeApply);
})();
