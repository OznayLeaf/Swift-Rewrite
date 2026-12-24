/*
 * Smooth stable viewport height (2026-12-24, replaces the static pin).
 *
 * Mobile Chrome changes the visual viewport height as its URL bar
 * slides away/returns while scrolling. A fixed-height shell then floats
 * up with a dead strip below; a plain 100dvh shell jumps in steps when
 * Chrome updates the unit. This script instead tracks
 * visualViewport.height every frame and eases the shell height toward
 * it with a critically-damped rAF lerp: movement starts immediately
 * (no debounce) and settles smoothly in ~150ms, so the tab bar, player
 * overlay and content glide with the browser chrome instead of snapping
 * after a delay. The stylesheet's 100dvh is the pre-JS fallback.
 */
(function () {
    if (typeof window === 'undefined') return;

    function viewportHeight() {
        return window.visualViewport ? window.visualViewport.height : window.innerHeight;
    }

    var target = viewportHeight();
    var current = target;
    var raf = null;
    var pin = null;

    function apply(height) {
        var h = height + 'px';
        document.documentElement.style.height = h;
        if (!pin) {
            pin = document.createElement('style');
            pin.id = 'swift-viewport-pin';
            document.head.appendChild(pin);
        }
        pin.textContent = 'body,#root{height:' + h + ' !important}';
    }

    function tick() {
        var next = current + (target - current) * 0.25;
        if (Math.abs(target - next) < 0.5) {
            current = target;
            apply(Math.round(current));
            raf = null;
            return;
        }
        current = next;
        apply(Math.round(current));
        raf = requestAnimationFrame(tick);
    }

    function onResize() {
        target = viewportHeight();
        if (raf === null) raf = requestAnimationFrame(tick);
    }

    apply(Math.round(current));
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
})();
