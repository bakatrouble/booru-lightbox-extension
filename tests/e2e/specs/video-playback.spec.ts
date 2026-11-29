import { expect, test } from '@playwright/test';

const COUNT = 12;
const SAMPLE_MS = 250;
const SAMPLES = 12; // 3 s of wall-clock sampling
// Real-time playback advances roughly 1 media second per wall second. A
// stalled decoder leaves currentTime almost unchanged over the window.
const MIN_ADVANCE_S = 1.5;
const HAVE_FUTURE_DATA = 3; // HTMLMediaElement.HAVE_FUTURE_DATA, Node-side

test('playback advances on the last of many video slides after a fast sweep', async ({
    page,
}) => {
    await page.goto(`/?videos=${COUNT}`);
    await page.locator('.thumb').first().click();
    const lightbox = page.locator('.lightbox');
    await expect(lightbox).toContainText(`1 / ${COUNT}`);

    // Sweep to the end without waiting for any slide to settle.
    for (let i = 1; i < COUNT; i++) {
        await page.keyboard.press('ArrowRight');
    }
    await expect(lightbox).toContainText(`${COUNT} / ${COUNT}`);

    const last = page.locator(`.slide-${COUNT - 1} video`);
    await expect
        .poll(() => last.evaluate((v: HTMLVideoElement) => v.readyState))
        .toBeGreaterThanOrEqual(HAVE_FUTURE_DATA);

    // Start playback through the viewer's own click-to-toggle.
    await page.locator(`.slide-${COUNT - 1} .video`).click();
    await expect
        .poll(() => last.evaluate((v: HTMLVideoElement) => v.paused))
        .toBe(false);

    const samples = await last.evaluate(
        async (v: HTMLVideoElement, [stepMs, count]) => {
            const out: number[] = [];
            for (let i = 0; i < count; i++) {
                await new Promise((r) => setTimeout(r, stepMs));
                out.push(v.currentTime);
            }
            return out;
        },
        [SAMPLE_MS, SAMPLES] as const,
    );

    const advance = samples[samples.length - 1]! - samples[0]!;
    expect(
        advance,
        `currentTime samples (s): ${samples.map((s) => s.toFixed(2)).join(', ')}`,
    ).toBeGreaterThanOrEqual(MIN_ADVANCE_S);
});
