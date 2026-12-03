import { useLayoutEffect, useRef, useState } from 'react';

/**
 * An element's width in CSS pixels, read before the first paint and followed on resize, so a chart can draw in its own pixels (rounded
 * corners and dots stay round at any width). Before it is read, and where layout is not computed (jsdom), it is 0.
 */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const read = () => setWidth(node.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
