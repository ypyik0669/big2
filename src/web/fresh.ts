/** Whether a page the server hands out starts another script than the one running here. A page that is not the game does not count. */
export const isNewer = (page: string, running: string): boolean =>
  page.includes('<script type="module"') && !page.includes(`"${running}"`);

/**
 * Starts the page over if the game has been updated since it was loaded. A phone keeps a page asleep for
 * days, and what wakes up is the game as it was then.
 */
export async function renewIfOutdated(): Promise<void> {
  const running = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!running) return;
  const page = await fetch('/', { cache: 'no-cache' }).then(
    (answer) => (answer.ok ? answer.text() : ''),
    () => '',
  );
  if (isNewer(page, running)) location.reload();
}
