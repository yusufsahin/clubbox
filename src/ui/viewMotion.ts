const running = new WeakMap<HTMLElement, Animation>();

/** Short, interruptible entry transitions. No layout animation on polling. */
export function enterSurface(element: HTMLElement | null, distance = 6): void {
  if (!element || typeof element.animate !== 'function') return;
  running.get(element)?.cancel();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const animation = element.animate([
    { opacity: 0.65, transform: `translateY(${distance}px)` },
    { opacity: 1, transform: 'translateY(0)' },
  ], { duration: 180, easing: 'cubic-bezier(.2,.75,.25,1)' });
  running.set(element, animation);
  animation.onfinish = animation.oncancel = () => {
    if (running.get(element) === animation) running.delete(element);
  };
}
