# Layout stability

Date: 2027-01-02

The browser preloads Inter and the semibold wordmark font. On a slow first visit, a fallback that has already painted stays in use for that document. Both header marks reserve the square source image's aspect ratio.

Home reserves space for an exact match and its search status. The chart, review queues and operations overview use placeholders sized for their responses. Reports keeps the stage summary in place when the count is zero. Patient intake keeps the source timestamp beside the source record, and the upload guide sizes its steps together so that the Previous button stays put. The treatment episode summary uses a short status placeholder while the request is pending.

Codex exercised the synthetic app in Chromium at 375 and 1280 CSS pixels with cache disabled, 400 ms latency, 1 Mbps down and 320 kbps up. The in-memory server exercises the unavailable states of some clinical services. Populated queues and longer translated messages can occupy more space. The patient search browser test checks the position of the follow-up action while searching and clearing an exact code.

## Skeleton measurements

Codex held API responses in Playwright, measured the loading rectangles, then released the responses and measured the rendered content at 375, 768 and 1280 CSS pixels. The report table uses a 48-pixel action and a 24-pixel patient line plus the row divider. The patient option pager stays visible for a single populated page. The roster reserves one row, including its wrapped badge on phones. The chart uses the same role-specific tab count and available-width threshold while loading.

The lab queues reserve their empty message, held results reserve the disabled notice and follow-ups reserve the message and retry action. The eventual number of orders, patient rows and wrapped lines is unknown on first load. Populated or differently worded responses can still grow. The clinical identity hold limited History coverage in the synthetic environment.

The recorded response summary reserves a short message. The usage calendar includes the same wrapping readout and key while loading and reserves the mobile summary height for a year with uploads. The lab queue browser test compares placeholder and empty-state rectangles with the response held until measurement.
