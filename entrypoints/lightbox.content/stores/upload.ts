import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { renderSlideToBytes } from '~lightbox/imageEncoder';
import { MediaType } from '~lightbox/mediaType';
import { useMediaStore } from '~lightbox/stores/media';
import { useViewerStore } from '~lightbox/stores/viewer';

// Upload targets from the external uploader extension, the currently held
// keys for hotkey matching, and the upload itself. Images go as base64 JPEG
// rendered from the slide's <img>; GIFs and videos go as URLs.
const UPLOADER_ID = 'uploader@bakatrouble.me';

export const useUploadStore = defineStore('upload', () => {
    const viewer = useViewerStore();
    const media = useMediaStore();

    const uploadLinks = ref<UploadLink[]>([]);
    const pressedKeys = ref(new Set<string>());

    // A key held across a close would otherwise stay in the set forever
    // (its keyup is ignored while closed), corrupting later hotkey matches.
    // Clearing on close covers every close path, including rescan.
    // Pending uploads intentionally survive the close: their waiting
    // notices stay up in the uploader and they flush on the next load.
    watch(
        () => viewer.show,
        (show) => {
            if (!show) {
                clearKeys();
            }
        },
    );

    const fetchLinks = async () => {
        try {
            uploadLinks.value =
                (await browser.runtime.sendMessage(UPLOADER_ID, {
                    type: 'getUploadLinks',
                })) || [];
        } catch {
            // uploader extension not installed - no upload buttons
        }
    };

    const addKey = (key: string) => {
        pressedKeys.value.add(key);
    };

    const releaseKey = (key: string) => {
        pressedKeys.value.delete(key);
    };

    const clearKeys = () => {
        pressedKeys.value.clear();
    };

    const matchHotkey = (): UploadLink | undefined => {
        const pressedKeysArray = [...pressedKeys.value];
        return uploadLinks.value.find((uploadLink) => {
            const hotkeyKeys = uploadLink.hotkey;
            const keysDiff = hotkeyKeys
                .filter((x) => !pressedKeysArray.includes(x))
                .concat(
                    pressedKeysArray.filter((x) => !hotkeyKeys.includes(x)),
                );
            return keysDiff.length === 0;
        });
    };

    const uploadGif = async (uploadLink: UploadLink, src: string) => {
        await browser.runtime.sendMessage(UPLOADER_ID, {
            type: 'upload',
            method: 'gif',
            apiKey: uploadLink.apiKey,
            url: src,
        });
    };

    const uploadVideo = async (uploadLink: UploadLink, src: string) => {
        await browser.runtime.sendMessage(UPLOADER_ID, {
            type: 'upload',
            method: 'video',
            apiKey: uploadLink.apiKey,
            url: src,
        });
    };

    // Uploads requested before the full image arrives wait here until the
    // slide reports it (SlideContent drains on main-image load, drops on
    // main-image error). Entries
    // snapshot the slide index and its src: by flush time the viewer may
    // have moved on or rescanned, and a stale entry must never upload the
    // wrong image. Each entry owns its waiting notice in the uploader's
    // notification queue — one notice per pending upload, removed exactly
    // when its upload leaves the queue — so there is a single queue, never
    // two lists that can desync.
    const pendingUploads = ref<PendingUpload[]>([]);

    const sendWaitingNotice = async (noticeId: string, link: UploadLink) => {
        try {
            await browser.runtime.sendMessage(UPLOADER_ID, {
                type: 'notification',
                options: {
                    id: noticeId,
                    level: 'loading',
                    message: `Waiting for the full image to load… (${link.shortName || link.name})`,
                },
            });
        } catch {
            // uploader unreachable — queue silently, the upload fails loudly
        }
    };

    const removeNotice = async (noticeId: string) => {
        try {
            await browser.runtime.sendMessage(UPLOADER_ID, {
                type: 'remove-notification',
                options: { id: noticeId },
            });
        } catch {
            // best effort
        }
    };

    const clearPending = async () => {
        const ids = pendingUploads.value.map((p) => p.noticeId);
        pendingUploads.value = [];
        await Promise.all(ids.map((id) => removeNotice(id)));
    };

    // Drop queued uploads for one slide without sending (main-image error).
    const dropPending = async (idx: number) => {
        const dropped = pendingUploads.value.filter((p) => p.idx === idx);
        if (dropped.length === 0) {
            return;
        }
        pendingUploads.value = pendingUploads.value.filter(
            (p) => p.idx !== idx,
        );
        await Promise.all(dropped.map((p) => removeNotice(p.noticeId)));
    };

    const upload = async (
        uploadLink: UploadLink,
        root: HTMLElement | undefined,
        idx: number = viewer.currentIdx,
    ) => {
        const loaded = media.loadedImages[idx];
        const item = loaded ? loaded.item : undefined;
        if (!item) {
            return;
        }
        if (item.src.endsWith('.gif')) {
            return uploadGif(uploadLink, item.src);
        }
        if (item.type === MediaType.Video) {
            return uploadVideo(uploadLink, item.src);
        }
        if (!media.fullLoaded[idx]) {
            const noticeId = crypto.randomUUID();
            pendingUploads.value.push({
                idx,
                link: uploadLink,
                noticeId,
                src: item.src,
            });
            await sendWaitingNotice(noticeId, uploadLink);
            return;
        }

        // `root` is the lightbox element for live requests (scope down to
        // the slide) or the slide element itself for flushed ones (it is
        // already the scope).
        const scope = root?.querySelector(`.slide-${idx}`) ?? root;
        const el = scope?.querySelector(
            '.content img.main',
        ) as HTMLImageElement | null;

        if (!el) {
            return;
        }

        // Worker-encoded off the main thread with the dimension-sum cap;
        // falls back to canvas rendering where workers are unavailable.
        // Sent as raw bytes: the uploader accepts photoArrayBuffer, which
        // skips the base64 inflate/deflate round-trip on both sides.
        const data = await renderSlideToBytes(el);

        await browser.runtime.sendMessage(UPLOADER_ID, {
            type: 'upload',
            method: 'photoArrayBuffer',
            apiKey: uploadLink.apiKey,
            data,
        });
    };

    const flushPending = async (
        idx: number,
        slideRoot: HTMLElement | undefined,
    ) => {
        const ready = pendingUploads.value.filter((p) => p.idx === idx);
        if (ready.length === 0) {
            return;
        }
        pendingUploads.value = pendingUploads.value.filter(
            (p) => p.idx !== idx,
        );
        // Each upload dismisses its own notice before sending, so notices
        // for other slides stay up; a rescan may have swapped the image at
        // this index, and a stale entry must not upload the wrong image.
        const currentSrc = media.loadedImages[idx]
            ? media.loadedImages[idx].item.src
            : undefined;
        for (const { link, noticeId, src } of ready) {
            await removeNotice(noticeId);
            if (src !== currentSrc) {
                continue;
            }
            await upload(link, slideRoot, idx);
        }
    };

    return {
        addKey,
        clearPending,
        dropPending,
        fetchLinks,
        flushPending,
        matchHotkey,
        pendingUploads,
        pressedKeys,
        releaseKey,
        clearKeys,
        upload,
        uploadLinks,
    };
});
