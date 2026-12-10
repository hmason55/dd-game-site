const pendingScene = '.game-home canvas[data-game-scene="true"]:not([data-scene-presented]):not(.renderer-unavailable *)';

/** Lets the fully opaque cover and its spinner reach a browser frame before room preparation starts. */
export async function waitForRoomLoadingFrame() {
    const overlay = document.querySelector('.room-transition-overlay.active');
    if (!overlay || overlay.hasAttribute('data-room-covered')) return;

    const visibility = new AbortController();
    const hidden = new Promise(resolve => {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) resolve();
        }, { signal: visibility.signal });
    });

    try {
        if (!document.hidden) {
            // Flush the new opacity so getAnimations includes the outgoing CSS transition.
            getComputedStyle(overlay).opacity;
            await Promise.race([hidden, Promise.allSettled(overlay.getAnimations().map(animation => animation.finished))]);
        }
        if (!overlay.classList.contains('active')) return;

        holdUntilSceneIsReady(overlay);
        if (!document.hidden) {
            await Promise.race([hidden, new Promise(resolve => {
                requestAnimationFrame(() => requestAnimationFrame(resolve));
            })]);
        }
    } finally {
        visibility.abort();
    }
}

/** Keeps the screen covered until room loading ends and the destination paints or shows its fallback. */
function holdUntilSceneIsReady(overlay) {
    const shell = overlay.closest('.game-shell');
    if (!shell) return;
    const isReady = () => !overlay.classList.contains('active') && !shell.querySelector(pendingScene);
    let revealing = false;
    const observer = new MutationObserver(() => {
        if (revealing || !isReady()) return;
        revealing = true;
        // Give the room and menu render batches a frame to settle before exposing a canvas.
        requestAnimationFrame(() => {
            revealing = false;
            if (!isReady()) return;
            observer.disconnect();
            overlay.removeAttribute('data-room-covered');
        });
    });
    overlay.setAttribute('data-room-covered', '');
    observer.observe(shell, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['class', 'data-game-scene', 'data-scene-presented']
    });
}
