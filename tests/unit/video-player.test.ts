import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import VideoPlayer from '~lightbox/components/VideoPlayer.vue';
import { useVideoPlayback } from '~lightbox/composables/useVideoPlayback';
import { useVideoToolbar } from '~lightbox/composables/useVideoToolbar';
import { useViewerStore } from '~lightbox/stores/viewer';

// The toolbar owns no DOM: every test below mounts a stub host and drives
// document-level events. Each test unmounts — the listeners under test live
// on `document`, so a leak would pollute the rest of the file.
const mountToolbar = (current: boolean) => {
    const onTogglePlay = vi.fn();
    const isCurrent = ref(current);
    const wrapper = mount(
        defineComponent({
            setup() {
                return useVideoToolbar({
                    isCurrent: () => isCurrent.value,
                    onTogglePlay,
                });
            },
            render() {
                return h('div');
            },
        }),
        { attachTo: document.body },
    );
    return { isCurrent, onTogglePlay, wrapper };
};

const idleHideMs = 450;

afterEach(() => {
    document.body.innerHTML = '';
});

describe('video toolbar', () => {
    it('hides after the idle timeout', async () => {
        const { wrapper } = mountToolbar(true);
        try {
            expect(wrapper.vm.toolbar).toBe(true);
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });

    it('mousemove shows the toolbar and reschedules hiding', async () => {
        const { wrapper } = mountToolbar(true);
        try {
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(false);

            document.dispatchEvent(new Event('mousemove'));
            expect(wrapper.vm.toolbar).toBe(true);
            await new Promise((r) => setTimeout(r, 150));
            expect(wrapper.vm.toolbar).toBe(true);
            await new Promise((r) => setTimeout(r, 300));
            expect(wrapper.vm.toolbar).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });

    it('lock prevents hiding until unlocked', async () => {
        const { wrapper } = mountToolbar(true);
        try {
            wrapper.vm.toolbarLock = true;
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(true);

            wrapper.vm.toolbarLock = false;
            document.dispatchEvent(new Event('mousemove'));
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });

    it('ignores mousemove and Space while not current', async () => {
        const { onTogglePlay, wrapper } = mountToolbar(false);
        try {
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(false);

            document.dispatchEvent(new Event('mousemove'));
            document.dispatchEvent(
                new KeyboardEvent('keydown', { code: 'Space' }),
            );
            await nextTick();
            expect(wrapper.vm.toolbar).toBe(false);
            expect(onTogglePlay).not.toHaveBeenCalled();
        } finally {
            wrapper.unmount();
        }
    });

    it('Space toggles playback while current', async () => {
        const { onTogglePlay, wrapper } = mountToolbar(true);
        try {
            document.dispatchEvent(
                new KeyboardEvent('keydown', { code: 'Space' }),
            );
            expect(onTogglePlay).toHaveBeenCalledTimes(1);
        } finally {
            wrapper.unmount();
        }
    });

    it('detaches listeners on slide-away', async () => {
        const { isCurrent, wrapper } = mountToolbar(true);
        try {
            await new Promise((r) => setTimeout(r, idleHideMs));
            expect(wrapper.vm.toolbar).toBe(false);

            isCurrent.value = false;
            await nextTick();
            document.dispatchEvent(new Event('mousemove'));
            await nextTick();
            // with the old always-attached listener this would show again
            expect(wrapper.vm.toolbar).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });
});

describe('video press-to-toggle', () => {
    const mountPlayback = () => {
        const wrapper = mount(
            defineComponent({
                setup() {
                    return { pb: useVideoPlayback() };
                },
                render() {
                    return h('div');
                },
            }),
            { attachTo: document.body },
        );
        return wrapper;
    };

    const press = (x: number, y: number) =>
        ({ clientX: x, clientY: y }) as MouseEvent;

    it('click toggles playback, drag does not', async () => {
        const wrapper = mountPlayback();
        try {
            const { pb } = wrapper.vm as unknown as {
                pb: ReturnType<typeof useVideoPlayback>;
            };
            expect(pb.playing.value).toBe(false);

            pb.onPressStart(press(10, 10));
            pb.onPressEnd(press(10, 10));
            expect(pb.playing.value).toBe(true);

            pb.onPressStart(press(10, 10));
            pb.onPressEnd(press(30, 10));
            expect(pb.playing.value).toBe(true);
        } finally {
            wrapper.unmount();
        }
    });

    it('release without a press never toggles', async () => {
        const wrapper = mountPlayback();
        try {
            const { pb } = wrapper.vm as unknown as {
                pb: ReturnType<typeof useVideoPlayback>;
            };
            pb.onPressEnd(press(0, 0));
            expect(pb.playing.value).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });
});

describe('video buffered ranges', () => {
    const mountPlaybackWithVideo = () => {
        // NOTE: `video` must be top-level setup state. `proxyRefs` is
        // shallow: assigning through the nested `pb` object (`vm.pb.video`)
        // would *replace* the ref instead of setting `.value`, silently
        // disconnecting the composable's closure (reads still look right).
        // SFC `ref="video"` templates are unaffected — only manual render
        // functions hit this.
        const wrapper = mount(
            defineComponent({
                setup() {
                    const pb = useVideoPlayback();
                    return { pb, video: pb.video };
                },
                render() {
                    const vm = this as unknown as {
                        video: HTMLVideoElement;
                    };
                    return h('video', {
                        ref: (el: unknown) => {
                            vm.video = el as HTMLVideoElement;
                        },
                    });
                },
            }),
            { attachTo: document.body },
        );
        return wrapper;
    };

    const setBuffered = (el: HTMLVideoElement, ranges: [number, number][]) => {
        Object.defineProperty(el, 'buffered', {
            configurable: true,
            value: {
                length: ranges.length,
                start: (i: number) => ranges[i]![0],
                end: (i: number) => ranges[i]![1],
            },
        });
    };

    const stubMedia = () => {
        const proto = HTMLMediaElement.prototype as unknown as Record<
            string,
            unknown
        >;
        const origPlay = proto.play;
        const origPause = proto.pause;
        proto.play = vi.fn().mockResolvedValue(undefined);
        proto.pause = vi.fn();
        return () => {
            proto.play = origPlay;
            proto.pause = origPause;
        };
    };

    it('reports ranges that arrive without a progress event', async () => {
        const restore = stubMedia();
        const wrapper = mountPlaybackWithVideo();
        try {
            // useEventListener registers in a post-flush watcher
            await nextTick();
            const { pb } = wrapper.vm as unknown as {
                pb: ReturnType<typeof useVideoPlayback>;
            };
            const el = wrapper.find('video').element as HTMLVideoElement;

            setBuffered(el, [[0, 10]]);
            el.dispatchEvent(new Event('progress'));
            await nextTick();
            expect(pb.bufferedSegments.value).toEqual([{ end: 10, start: 0 }]);

            // seek tail from cache: no `progress` follows, only `seeked`.
            // The old progress-only sync never reported this range.
            setBuffered(el, [
                [0, 10],
                [20, 30],
            ]);
            el.dispatchEvent(new Event('seeked'));
            await nextTick();
            expect(pb.bufferedSegments.value).toEqual([
                { end: 10, start: 0 },
                { end: 30, start: 20 },
            ]);
        } finally {
            wrapper.unmount();
            restore();
        }
    });
});

describe('video element pool', () => {
    const mountPlayer = (src: string, pinia: ReturnType<typeof createPinia>) =>
        mount(VideoPlayer as any, {
            attachTo: document.body,
            props: { isCurrent: true, panning: false, src },
            global: {
                plugins: [pinia],
                stubs: { Btn: true, Panel: true, Slider: true },
            },
        });

    it('hands a released element to the next player with the new source', async () => {
        const load = vi
            .spyOn(HTMLMediaElement.prototype, 'load')
            .mockImplementation(() => undefined);
        const pinia = createPinia();
        setActivePinia(pinia);
        const first = mountPlayer('https://example.test/a.mp4', pinia);
        const firstEl = first.find('video').element as HTMLVideoElement;
        expect(firstEl.getAttribute('src')).toBe('https://example.test/a.mp4');
        first.unmount();
        // released: detached, source dropped, reload aborts the fetch
        expect(firstEl.isConnected).toBe(false);
        expect(firstEl.hasAttribute('src')).toBe(false);
        expect(load).toHaveBeenCalledTimes(1);

        const second = mountPlayer('https://example.test/b.mp4', pinia);
        try {
            const secondEl = second.find('video').element;
            expect(secondEl).toBe(firstEl);
            expect(secondEl.getAttribute('src')).toBe(
                'https://example.test/b.mp4',
            );
        } finally {
            second.unmount();
            load.mockRestore();
        }
    });

    it('holds the element only while current and visible', async () => {
        const load = vi
            .spyOn(HTMLMediaElement.prototype, 'load')
            .mockImplementation(() => undefined);
        const setVisibility = (state: 'visible' | 'hidden') => {
            Object.defineProperty(document, 'visibilityState', {
                configurable: true,
                get: () => state,
            });
            document.dispatchEvent(new Event('visibilitychange'));
        };
        const pinia = createPinia();
        setActivePinia(pinia);
        const isCurrent = ref(true);
        const wrapper = mount(VideoPlayer as any, {
            attachTo: document.body,
            props: {
                isCurrent: isCurrent.value,
                panning: false,
                src: 'https://example.test/hold.mp4',
            },
            global: {
                plugins: [pinia],
                stubs: { Btn: true, Panel: true, Slider: true },
            },
        });
        const setCurrent = async (value: boolean) => {
            await wrapper.setProps({ isCurrent: value });
            await nextTick();
        };
        try {
            expect(wrapper.find('video').exists()).toBe(true);

            await setCurrent(false);
            expect(wrapper.find('video').exists()).toBe(false);
            expect(load).toHaveBeenCalledTimes(1);

            await setCurrent(true);
            expect(wrapper.find('video').exists()).toBe(true);
            expect(wrapper.find('video').attributes('src')).toBe(
                'https://example.test/hold.mp4',
            );

            setVisibility('hidden');
            await nextTick();
            expect(wrapper.find('video').exists()).toBe(false);

            setVisibility('visible');
            await nextTick();
            expect(wrapper.find('video').exists()).toBe(true);
        } finally {
            setVisibility('visible');
            wrapper.unmount();
            load.mockRestore();
        }
    });

    it('does not pass the source to the root element', async () => {
        const pinia = createPinia();
        setActivePinia(pinia);
        const wrapper = mountPlayer('https://example.test/c.mp4', pinia);
        try {
            expect(wrapper.element.hasAttribute('src')).toBe(false);
        } finally {
            wrapper.unmount();
        }
    });
});

describe('video resume and last-frame placeholder', () => {
    it('keeps the last frame and resumes the position on reattach', async () => {
        const load = vi
            .spyOn(HTMLMediaElement.prototype, 'load')
            .mockImplementation(() => undefined);
        const getContext = vi
            .spyOn(HTMLCanvasElement.prototype, 'getContext')
            .mockReturnValue({ drawImage: vi.fn() } as any);
        const pinia = createPinia();
        setActivePinia(pinia);
        const wrapper = mount(VideoPlayer as any, {
            attachTo: document.body,
            props: {
                isCurrent: true,
                panning: false,
                src: 'https://example.test/resume.mp4',
            },
            global: {
                plugins: [pinia],
                stubs: { Btn: true, Panel: true, Slider: true },
            },
        });
        const el = wrapper.find('video').element as HTMLVideoElement;
        const own = ['readyState', 'videoWidth', 'videoHeight', 'currentTime'];
        Object.defineProperty(el, 'readyState', {
            configurable: true,
            get: () => 2,
        });
        Object.defineProperty(el, 'videoWidth', {
            configurable: true,
            get: () => 1920,
        });
        Object.defineProperty(el, 'videoHeight', {
            configurable: true,
            get: () => 1080,
        });
        Object.defineProperty(el, 'currentTime', {
            configurable: true,
            writable: true,
            value: 12.5,
        });
        try {
            await wrapper.setProps({ isCurrent: false });
            await nextTick();
            expect(wrapper.find('video').exists()).toBe(false);
            expect(wrapper.find('canvas').exists()).toBe(true);
            expect(getContext).toHaveBeenCalled();

            // the pool hands back the same element with its position reset
            (el as unknown as { currentTime: number }).currentTime = 0;
            await wrapper.setProps({ isCurrent: true });
            await nextTick();
            const again = wrapper.find('video').element as HTMLVideoElement;
            expect(again).toBe(el);
            again.dispatchEvent(new Event('loadedmetadata'));
            expect(again.currentTime).toBe(12.5);

            again.dispatchEvent(new Event('loadeddata'));
            await nextTick();
            expect(wrapper.find('canvas').exists()).toBe(false);
        } finally {
            for (const key of own) {
                delete (el as unknown as Record<string, unknown>)[key];
            }
            wrapper.unmount();
            load.mockRestore();
            getContext.mockRestore();
        }
    });
});

describe('video toolbar teleport', () => {
    it('renders in place until loaded, then moves to the store target', async () => {
        const pinia = createPinia();
        setActivePinia(pinia);
        const viewer = useViewerStore(pinia);
        const target = document.createElement('div');
        document.body.appendChild(target);
        viewer.toolbarTarget = target;
        // `as any`: test-utils cannot infer <script setup> props.
        const wrapper = mount(VideoPlayer as any, {
            attachTo: document.body,
            props: { isCurrent: true, panning: false },
            global: {
                plugins: [pinia],
                stubs: { Btn: true, Panel: true, Slider: true },
            },
        });
        try {
            expect(target.querySelector('.video-toolbar')).toBeNull();
            wrapper
                .find('video')
                .element.dispatchEvent(new Event('loadedmetadata'));
            await nextTick();
            await flushPromises();
            expect(target.querySelector('.video-toolbar')).not.toBeNull();
        } finally {
            wrapper.unmount();
            target.remove();
        }
    });
});
