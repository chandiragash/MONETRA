let dismissed = false;

/**
 * Smoothly fades out and removes the initial HTML preloader once essential
 * application resources are ready. Safe to call multiple times; runs only once
 * so internal navigation never re-displays the initial preloader.
 */
export function dismissInitialPreloader(): void {
    if (dismissed || typeof document === 'undefined') return;
    dismissed = true;

    const el = document.getElementById('monetra-preloader');
    if (!el) return;

    const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const finalize = () => {
        el.classList.add('is-hidden');
        const delay = prefersReducedMotion ? 50 : 450;
        window.setTimeout(() => {
            el.remove();
        }, delay);
    };

    const fontsReady =
        document.fonts && typeof document.fonts.ready?.then === 'function'
            ? Promise.race([
                  document.fonts.ready.then(() => undefined),
                  new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
              ])
            : Promise.resolve();

    void fontsReady.then(() => {
        window.requestAnimationFrame(finalize);
    });
}

export function isInitialPreloaderVisible(): boolean {
    if (dismissed || typeof document === 'undefined') return false;
    const el = document.getElementById('monetra-preloader');
    return Boolean(el && !el.classList.contains('is-hidden'));
}
