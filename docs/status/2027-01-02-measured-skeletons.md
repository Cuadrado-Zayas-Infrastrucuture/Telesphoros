# Skeleton measurements

Date: 2027-01-02

Codex held API responses in Playwright, measured the loading rectangles, then released the responses and measured the rendered content at 375, 768 and 1280 CSS pixels. The report table uses a 48-pixel action and a 24-pixel patient line plus the row divider. The patient option pager stays visible for a single populated page. The roster reserves one row, including its wrapped badge on phones. The chart uses the same role-specific tab count and available-width threshold while loading.

The lab queues reserve their empty message, held results reserve the disabled notice and follow-ups reserve the message and retry action. The eventual number of orders, patient rows and wrapped lines is unknown on first load. Populated or differently worded responses can still grow. The clinical identity hold limited History coverage in the synthetic environment.

The recorded response summary reserves a short message. The usage calendar includes the same wrapping readout and key while loading and reserves the mobile summary height for a year with uploads. The lab queue browser test compares placeholder and empty-state rectangles with the response held until measurement.
