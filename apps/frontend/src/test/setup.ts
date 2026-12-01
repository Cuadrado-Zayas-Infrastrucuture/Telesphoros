import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, expect } from 'vitest';
import * as axeMatchers from 'vitest-axe/matchers';

expect.extend(axeMatchers);
afterEach(() => cleanup());
// Lazy route chunks (e.g. PatientPage + drug-list-data) can exceed RTL's 1s default under parallel workers.
configure({ asyncUtilTimeout: 20_000 });

// axe-core probes <canvas> for colour-contrast checks; jsdom has no canvas and logs noise.
// Contrast is verified in the real browser by the Playwright suite instead.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

// JSDOM has no viewport; landing navigation scroll is checked in Playwright.
window.scrollTo = () => {};

// jsdom has no ResizeObserver, which the tooltip's placement code (Radix, specs/042) asks for when a tooltip opens.
// Placement itself is checked in a real browser.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom has no native modal lifecycle; browser tests exercise real focus containment and Escape.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
