/*
 * Stable viewport height (Phase 11 follow-up, revised 2026-12-24).
 *
 * Mobile browsers resize the layout viewport when their URL bar shows or
 * hides while scrolling, which shifted the shell (tab bar, player
 * overlay) up and down. CSS 100svh did not hold on the user's Chrome.
 * The height is therefore pinned in JS:
 *   - installed PWAs (standalone/fullscreen) are not pinned at all: their
 *     viewport is already stable, and pinning a transient initial height
 *     there left a dead black strip below the app.
 *   - browser tabs pin to the URL-bar-visible (small) height: growth is
 *     ignored, a shrink of under 140px (the bar appearing after a load
 *     with it hidden) is adopted once, and width changes are adopted
 *     only when stable for 250ms and beyond a 20px tolerance (scrollbar
 *     noise). The on-screen keyboard (a >140px shrink) never re-pins.
 * The area the grown viewport exposes below the pinned shell is filled
 * by the fixed Backdrop layer (ui/Backdrop.tsx), so no strip shows.
 */
(function () {
    var standalone =
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator && window.navigator.standalone === true);
    if (standalone) return;

    var lastWidth = window.innerWidth;
    var pinHeight = window.innerHeight;
    var timer = null;
    // First ~2 s the pin may still grow: launch transitions (notably the
    // installed PWA window sizing itself) can report a transiently small
    // height, and locking that in would leave a dead strip below the app.
    var settleUntil = Date.now() + 2000;

    function apply(height) {
        var h = height + 'px';
        document.documentElement.style.height = h;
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
            var width = window.innerWidth;
            var height = window.innerHeight;
            if (Math.abs(width - lastWidth) > 20) {
                lastWidth = width;
                pinHeight = height;
                apply(pinHeight);
                return;
            }
            if (Date.now() < settleUntil && height > pinHeight) {
                pinHeight = height;
                apply(pinHeight);
                return;
            }
            if (height < pinHeight && pinHeight - height < 140) {
                pinHeight = height;
                apply(pinHeight);
            }
        }, 250);
    }

    apply(pinHeight);
    window.addEventListener('resize', maybeApply);
    window.addEventListener('orientationchange', maybeApply);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', maybeApply);
})();
