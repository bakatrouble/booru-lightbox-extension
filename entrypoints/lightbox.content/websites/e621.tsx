import { MediaType } from '~lightbox/mediaType';

const e621CollectImages: CollectImagesOptions = {
    callback: async (): Promise<MediaListItem[]> =>
        Array.from(document.querySelectorAll('article.thumbnail')).map(
            (elem) => {
                const el = elem as HTMLElement;
                const fileUrl = el.getAttribute('data-file-url')!;
                const previewUrl = el.getAttribute('data-preview-url')!;
                const fileExt = el.getAttribute('data-file-ext');
                const tags = el.getAttribute('data-tags');
                const pageUrl = el.querySelector('a')!.href;
                let item: MediaListItem['item'];
                switch (fileExt) {
                    case 'swf':
                        item = {
                            src: el.querySelector('img')!.src,
                            type: MediaType.Image,
                            pageUrl,
                        };
                        break;
                    case 'webm':
                    case 'mp4':
                        item = {
                            preview: previewUrl,
                            src: fileUrl,
                            type: MediaType.Video,
                            pageUrl,
                        };
                        break;
                    default:
                        item = {
                            preview: previewUrl,
                            src: fileUrl,
                            type: MediaType.Image,
                            pageUrl,
                        };
                        break;
                }
                const width = Number(el.getAttribute('data-width'));
                const height = Number(el.getAttribute('data-height'));
                if (width > 0 && height > 0) {
                    item.width = width;
                    item.height = height;
                }
                item.label = async () => {
                    try {
                        return await browser.runtime.sendMessage(
                            'uploader@bakatrouble.me',
                            {
                                type: 'getLabel',
                                website: 'e621',
                                tags,
                            },
                        );
                    } catch (_e) {
                        return undefined;
                    }
                };
                return {
                    el,
                    item,
                };
            },
        ),
    domains: ['e621.net', 'e926.net'],
    getPrevPageUrl: () =>
        document.querySelector('#paginator-prev')?.getAttribute('href') ??
        undefined,
    getNextPageUrl: () =>
        document.querySelector('#paginator-next')?.getAttribute('href') ??
        undefined,
};
export default e621CollectImages;
