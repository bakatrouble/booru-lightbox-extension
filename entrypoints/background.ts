export default defineBackground({
    main: () => {
        browser.webRequest.onHeadersReceived.addListener(
            ({ responseHeaders /*url*/ }) => {
                // console.log('Adding CSP header to', url, responseHeaders);
                responseHeaders = responseHeaders?.filter(
                    (h) => h.name.toLowerCase() !== 'content-security-policy',
                );
                responseHeaders?.push({
                    name: 'content-security-policy',
                    value: '*',
                });
                return { responseHeaders };
            },
            {
                urls: [
                    '*://*.e621.net/*',
                    '*://*.e926.net/*',
                    '*://*.gelbooru.com/*',
                ],
                // Documents only: the CSP header applies to pages. Media,
                // image and script responses skip this blocking hop.
                types: ['main_frame', 'sub_frame'],
            },
            ['blocking', 'responseHeaders'],
        );
    },
});
