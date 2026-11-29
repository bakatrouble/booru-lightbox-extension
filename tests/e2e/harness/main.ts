import { MediaType } from '~lightbox/mediaType';
import './harness.css';
import { mountApp } from '~lightbox/mount';

// The viewer talks to WebExtension APIs that do not exist on a plain page.
// Stub the subset it touches so the harness exercises the real components.
(window as any).browser = {
    storage: {
        sync: {
            get: async () => ({}),
            set: async () => {},
            remove: async () => {},
        },
    },
    runtime: {
        sendMessage: async () => undefined,
    },
};

// `?videos=N` replaces the static image thumbs with N video thumbs. They
// point at `videoSrc` when given, else at the local clip. Each slot gets its
// own `i=` query so the HTTP cache cannot serve one fetch to every slot.
// Must run before mount: the viewer snapshots src on scan.
// `videoSrcs` (comma-separated) gives each slot its own URL and sets the count.
const params = new URLSearchParams(location.search);
const videoSrcs = params.get('videoSrcs')?.split(',') ?? null;
const videoCount = videoSrcs?.length ?? Number(params.get('videos') ?? 0);
const videoSrc = params.get('videoSrc');
if (videoCount > 0) {
    document.querySelectorAll('.thumb').forEach((el) => {
        el.remove();
    });
    for (let i = 0; i < videoCount; i++) {
        const a = document.createElement('a');
        a.className = 'thumb';
        a.href = `#v${i}`;
        a.dataset.src = videoSrcs
            ? videoSrcs[i]!
            : videoSrc
              ? `${videoSrc}${videoSrc.includes('?') ? '&' : '?'}i=${i}`
              : `/clip.webm?i=${i}`;
        a.dataset.type = 'video';
        a.textContent = `thumb-video-${i}`;
        document.body.prepend(a);
    }
}

const mod: CollectImagesOptions = {
    callback: async () =>
        Array.from(document.querySelectorAll('.thumb')).map((el) => ({
            el: el as HTMLElement,
            item: {
                src: (el as HTMLElement).getAttribute('data-src')!,
                type:
                    (el as HTMLElement).dataset.type === 'video'
                        ? MediaType.Video
                        : MediaType.Image,
                pageUrl: (el as HTMLAnchorElement).href,
            },
        })),
    domains: 'harness',
};

mountApp(mod, '#app');
