# Layout shifts, touch and motion in the clinician app
Date: 2026-12-02

Every page and the main flows were loaded on a throttled 3G connection with the cache off at 375, 768 and 1280 px, with each layout shift
recorded. The causes found are fixed one per commit: the site header showed its signed-in links for a moment during sign-in; the worklist's
lower section was pushed down when the upper one answered later; Attach a report, the Reports filter, Settings and the patient list changed
height when their data arrived; a patient code was cut to two letters at 320 px; a report status word broke mid-word; cookie choices spilled
out of their buttons at 320 px; follow-up lines lost the space before the middle dot. Summed unprompted shift score: 2.71 to 0.30 at 375 px,
1.01 to 0.58 at 768 px, 0.39 to 0.23 at 1280 px. Motion: every transition utility now uses the app's own curve and 120 ms, the spinner turns
in 500 ms, landing reveals finish in 280 ms, and buttons drop the tap flash and double-tap wait. Front end only; no API, data or clinical
logic changes.
