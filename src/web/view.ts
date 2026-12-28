type View = Pick<VisualViewport, 'offsetTop' | 'addEventListener' | 'removeEventListener'>;

/**
 * With the keyboard up, a phone shows only a part of the page and moves that part about. Whatever is fixed to
 * the top of the page is then out of sight. This says how far down the part in view begins.
 */
export function followView(place: (top: number) => void, view: View | null = window.visualViewport): () => void {
  if (!view) return () => {};
  const follow = () => place(Math.max(0, view.offsetTop));
  follow();
  view.addEventListener('resize', follow);
  view.addEventListener('scroll', follow);
  return () => {
    view.removeEventListener('resize', follow);
    view.removeEventListener('scroll', follow);
  };
}
