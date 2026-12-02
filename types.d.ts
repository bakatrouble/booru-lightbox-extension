import { VNode } from 'vue';
import { MediaType } from '~lightbox/mediaType';

declare global {
    interface Window {
        galleryExtension?: {
            pushNotification: (options: {
                level: NotificationLevel;
                title: string;
                message: string;
            }) => string;
            updateNotification: (options: {
                id: string;
                level: NotificationLevel;
                title: string;
                message: string;
            }) => void;
        };
    }

    interface UploadLink {
        id: string;
        name: string;
        shortName: string;
        apiKey: string;
        hotkey: string[];
    }

    interface PendingUpload {
        link: UploadLink;
        idx: number;
        noticeId: string;
        src: string;
    }

    interface WxtBrowser {
        menus: browser.menus;
    }

    type MediaUrl = string;
    type MediaUrlCallback = () => Promise<MediaUrl>;
    type MediaLabel = string | VNode;
    type MediaLabelCallback = () => Promise<MediaLabel | undefined>;
    type MediaTypeValue = MediaType;
    type MediaTypeCallback = () => Promise<MediaTypeValue>;

    interface MediaData {
        preview?: MediaUrl | MediaUrlCallback;
        src: MediaUrl | MediaUrlCallback;
        label?: MediaLabel | MediaLabelCallback;
        type?: MediaTypeValue | MediaTypeCallback;
        pageUrl?: MediaUrl | MediaUrlCallback;
        // Source size in pixels, when the site publishes it. Seeds the layout
        // before the media loads.
        width?: number;
        height?: number;
    }
    interface MediaDataScalar {
        preview?: MediaUrl;
        src: MediaUrl;
        label?: MediaLabel;
        type?: MediaTypeValue;
        pageUrl?: MediaUrl;
        width?: number;
        height?: number;
    }
    type MediaDataCallback = () => Promise<MediaData>;

    interface MediaListItem {
        el: HTMLElement;
        item: MediaData | MediaDataCallback;
    }

    interface LoadedMediaListItem {
        el: HTMLElement;
        item: MediaDataScalar;
    }

    interface CollectImagesOptions {
        callback: () => Promise<MediaListItem[]>;
        domains: string | RegExp | (string | RegExp)[];
        rescanInterval?: number;
        getPrevPageUrl?: () => string | undefined;
        getNextPageUrl?: () => string | undefined;
    }

    interface Vector2 {
        x: number;
        y: number;
    }
}
