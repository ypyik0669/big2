interface Page extends EventTarget {
  readonly history: { readonly state: unknown; pushState(state: unknown, title: string): void; back(): void };
}

const HERE = 'big2.stay';

/** Who wants to be asked on this page, the last to come first, and whether the page is on its way back by its own doing. */
const pages = new WeakMap<Page, { asking: (() => void)[]; leaving: boolean }>();

// One extra entry to go back from. It is put back each time it has been used up, and never added twice.
const stay = (page: Page) => {
  if (page.history.state !== HERE) page.history.pushState(HERE, '');
};

function watch(page: Page) {
  const known = pages.get(page);
  if (known) return known;
  const made = { asking: [] as (() => void)[], leaving: false };
  pages.set(page, made);
  page.addEventListener('popstate', () => {
    if (made.leaving) {
      // The extra entry has gone with the screen it was for. If another screen wants one by now, here it is: nobody pressed anything.
      made.leaving = false;
      if (made.asking.length > 0) stay(page);
      return;
    }
    const ask = made.asking.at(-1);
    if (!ask) return;
    stay(page);
    ask();
  });
  return made;
}

/**
 * On Android, a slide in from the edge of the screen means "back", and a hand of cards reaches from edge to
 * edge. Until the returned function is called, going back stays on the page and calls `onBack` instead. After
 * that the page is as it was before: one step back leaves it.
 */
export function catchBack(onBack: () => void, page: Page = window): () => void {
  const here = watch(page);
  here.asking.push(onBack);
  // While the page is still on its way back from the screen before, the entry is put back when it gets there. If it has
  // got there and nothing was heard of it, it is put back now.
  if (here.leaving && page.history.state !== HERE) here.leaving = false;
  if (!here.leaving) stay(page);
  return () => {
    const at = here.asking.lastIndexOf(onBack);
    if (at >= 0) here.asking.splice(at, 1);
    if (here.asking.length > 0 || here.leaving || page.history.state !== HERE) return;
    here.leaving = true;
    page.history.back();
  };
}
