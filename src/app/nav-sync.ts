/**
 * Native has no URL: `BackHandler` in the Shell is the whole story (7.6). The
 * module exists so `Shell` can call one function on both platforms; Metro picks
 * `nav-sync.web.ts` for the web build.
 */
export function startNavSync(): () => void {
    return () => undefined;
}
