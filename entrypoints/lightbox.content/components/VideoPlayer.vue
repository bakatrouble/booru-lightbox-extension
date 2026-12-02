<script setup lang="ts">
import { useDocumentVisibility, useFullscreen } from '@vueuse/core';
import type { HTMLAttributes } from 'vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Btn from '~lightbox/atoms/Btn.vue';
import Panel from '~lightbox/atoms/Panel.vue';
import Slider from '~lightbox/atoms/Slider.vue';
import { useVideoPlayback } from '~lightbox/composables/useVideoPlayback';
import { useVideoToolbar } from '~lightbox/composables/useVideoToolbar';
import {
    acquireVideoElement,
    releaseVideoElement,
} from '~lightbox/composables/videoPool';
import { useViewerStore } from '~lightbox/stores/viewer';

interface VideoPlayerProps extends /* @vue-ignore */ HTMLAttributes {
    panning: boolean;
    isCurrent?: boolean;
    src: string;
}

const {
    panning,
    isCurrent,
    src,
    class: className,
    ...props
} = defineProps<VideoPlayerProps>();

const emit = defineEmits(['loadedMetadata']);

const viewer = useViewerStore();

const loaded = ref(false);
const host = ref<HTMLElement>();
const videoContainer = ref<HTMLElement>();
const fullscreenToolbarTarget = ref<HTMLElement>();
const {
    isFullscreen,
    isSupported: isFullscreenSupported,
    toggle: fullscreenToggle,
} = useFullscreen(videoContainer);

const {
    video,
    playing,
    currentTime,
    duration,
    volume,
    muted,
    formattedTime,
    formattedLength,
    bufferedSegments,
    togglePlay,
    pause,
    onPressStart: onMouseDown,
    onPressEnd: onMouseUp,
} = useVideoPlayback();

const { toolbar, blurToolbar, toolbarLock, hideToolbar } = useVideoToolbar({
    isCurrent: () => isCurrent,
    onTogglePlay: togglePlay,
});

// Kept across a release so the next attach can resume where this player left
// off, and show the last frame until the new element has one.
const PLACEHOLDER_MAX_WIDTH = 1280;
const HAVE_CURRENT_DATA = 2;
let savedTime = 0;
let wasPlaying = false;
let placeholder: HTMLCanvasElement | undefined;

const clearPlaceholder = () => {
    placeholder?.remove();
    placeholder = undefined;
};

const onLoadedData = () => clearPlaceholder();

// Copies the current frame. A cross-origin video taints the canvas, which
// still displays fine; only reading pixels back would fail.
const snapshot = (el: HTMLVideoElement) => {
    clearPlaceholder();
    if (el.readyState < HAVE_CURRENT_DATA || !el.videoWidth) return;
    const scale = Math.min(1, PLACEHOLDER_MAX_WIDTH / el.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(el.videoWidth * scale);
    canvas.height = Math.round(el.videoHeight * scale);
    canvas.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none';
    try {
        canvas
            .getContext('2d')
            ?.drawImage(el, 0, 0, canvas.width, canvas.height);
    } catch {
        return;
    }
    placeholder = canvas;
};

const onLoadedMetadata = () => {
    loaded.value = true;
    const el = video.value!;
    if (savedTime > 0) {
        el.currentTime = savedTime;
        savedTime = 0;
    }
    if (wasPlaying) {
        wasPlaying = false;
        void Promise.resolve(el.play()).catch(() => {});
    }
    emit('loadedMetadata', el.videoWidth, el.videoHeight);
};

// A player holds media only while its slide is current and its tab is
// visible. Otherwise the element goes back to the pool, which clears the
// source and frees the download and decoder. Hidden tabs and neighbouring
// slides therefore cost no decoder time.
const visibility = useDocumentVisibility();
const holding = computed(() => !!isCurrent && visibility.value === 'visible');

// The element is borrowed from the shared pool, so it is moved in by hand
// rather than rendered by the template (and carries no scoped attribute).
let borrowed: HTMLVideoElement | undefined;

const setSource = (url: string) => {
    if (borrowed && borrowed.getAttribute('src') !== url) {
        borrowed.src = url;
    }
};

const attach = () => {
    if (borrowed) return;
    const el = acquireVideoElement();
    el.loop = true;
    el.controls = false;
    el.draggable = false;
    el.setAttribute('unselectable', 'on');
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('loadeddata', onLoadedData);
    host.value!.append(el);
    borrowed = el;
    video.value = el;
    setSource(src);
};

const detach = () => {
    if (!borrowed) return;
    borrowed.removeEventListener('loadedmetadata', onLoadedMetadata);
    borrowed.removeEventListener('loadeddata', onLoadedData);
    savedTime = borrowed.currentTime;
    wasPlaying = !borrowed.paused;
    snapshot(borrowed);
    if (placeholder) host.value?.append(placeholder);
    video.value = undefined;
    releaseVideoElement(borrowed);
    borrowed = undefined;
};

onMounted(() => {
    if (holding.value) attach();
});

watch(holding, (hold) => (hold ? attach() : detach()));

watch(
    () => src,
    (url) => {
        // A different file starts from scratch: no saved position, no frame.
        savedTime = 0;
        wasPlaying = false;
        clearPlaceholder();
        setSource(url);
    },
);

onBeforeUnmount(detach);

watch(
    () => isCurrent,
    () => {
        if (!isCurrent) {
            hideToolbar();
        }
    },
);

defineExpose({
    pause,
});
</script>

<template>
    <div
        v-bind="props"
        ref="videoContainer"
        :class="['group', className]"
        :data-panning="panning"
        :data-paused="!playing"
        @mousedown="onMouseDown"
        @mouseup="onMouseUp"
    >
        <div ref="host" class="video-host" />

        <div class="shade">
            <btn icon="play" class="play-btn" />
        </div>

        <div ref="fullscreenToolbarTarget" />

        <Teleport
            :to="isFullscreen ? fullscreenToolbarTarget : viewer.toolbarTarget"
            :disabled="!isCurrent || !loaded || !viewer.toolbarTarget"
        >
            <div class="absolute bottom-5 left-0 right-0 flex flex-row justify-center items-center">
                <panel
                    class="video-toolbar w-1/2 blur-out transition-opacity-interactive!"
                    :data-visible="toolbar && isCurrent"
                    :data-blur="blurToolbar"
                    @mouseenter="toolbarLock = true"
                    @mouseleave="toolbarLock = false"
                    @mousedown.stop
                >
                    <btn
                        class="play-btn"
                        @click="playing = !playing"
                        :icon="playing ? 'pause' : 'play'"
                    />
                    <div class="flex flex-row items-center overflow-hidden w-10 hover:w-30 transition-all">
                        <btn
                            @click="muted = !muted"
                            :icon="muted ? 'volumeOff' : 'volumeHigh'"
                        />
                        <slider
                            class="w-24"
                            :model-value="volume"
                            :max="1"
                            @update:model-value="volume = $event!"
                        />
                    </div>
                    <span class="mx-4">{{ formattedTime }}</span>
                    <slider
                        :model-value="currentTime"
                        class="progress-slider grow"
                        :max="duration"
                        :buffers="bufferedSegments"
                        @update:model-value="currentTime = $event!"
                    />
                    <span class="mx-4">{{ formattedLength }}</span>
                    <btn
                        v-if="isFullscreenSupported"
                        @click="fullscreenToggle()"
                        icon="fullscreen"
                    />
                </panel>
            </div>
        </Teleport>
    </div>
</template>

<style scoped lang="css">
@reference "~/assets/tailwind.css";

@layer components {
    .video {
        @apply
            absolute
            overflow-hidden
            data-[panning="false"]:transition-[width,height,top,left];

        .video-host {
            @apply
                relative
                w-full
                h-full;

            :deep(video) {
                @apply
                    pointer-events-none
                    w-full
                    h-full;
            }
        }

        .shade {
            @apply
                absolute
                top-0
                left-0
                right-0
                bottom-0
                flex
                justify-center
                items-center
                transition-opacity
                bg-black/60
                group-data-[paused="false"]:opacity-0;

            .play-btn {
                @apply
                    transition-[scale]
                    group-data-[paused="false"]:scale-200;
            }
        }
    }

    .video-toolbar {
        @apply
            pointer-events-auto
            flex
            flex-row
            items-center;
    }
}
</style>
