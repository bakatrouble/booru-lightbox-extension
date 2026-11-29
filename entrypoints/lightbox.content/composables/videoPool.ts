// Shared pool of <video> elements. A VideoPlayer borrows one on mount and
// returns it on unmount, so navigating between slides reuses existing media
// elements instead of creating and tearing down decoders each time.
const POOL_LIMIT = 3;
const idle: HTMLVideoElement[] = [];

export function acquireVideoElement(): HTMLVideoElement {
    return idle.pop() ?? document.createElement('video');
}

// The caller must have removed its own listeners first: a released element
// may be handed straight to another owner.
export function releaseVideoElement(el: HTMLVideoElement): void {
    el.remove();
    if (!el.paused) {
        el.pause();
    }
    if (el.hasAttribute('src')) {
        // Dropping the source and reloading aborts the network fetch and
        // frees the decoder while the element sits idle in the pool.
        el.removeAttribute('src');
        el.load();
    }
    if (idle.length < POOL_LIMIT) {
        idle.push(el);
    }
}
