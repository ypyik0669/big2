interface Page extends EventTarget {
  readonly visibilityState: DocumentVisibilityState;
}
interface Lock extends EventTarget {
  release(): Promise<void>;
}
interface Device {
  readonly wakeLock?: { request(type: 'screen'): Promise<Lock> };
}

/**
 * Keeps the screen lit until the returned function is called. A phone left alone goes dark after half a
 * minute, and with the screen the game's connection goes too: too short a while to think, or to wait for a friend.
 */
export function keepAwake(page: Page = document, device: Device = navigator): () => void {
  let lock: Lock | null = null;
  let wanted = true;
  /** One request at a time. `again`: the page went and came back while the browser had not answered yet. */
  let asking = false;
  let again = false;

  const ask = async () => {
    if (!wanted || lock || page.visibilityState !== 'visible') return;
    if (asking) {
      again = true;
      return;
    }
    asking = true;
    try {
      const given = await device.wakeLock?.request('screen');
      if (!given) return;
      if (!wanted) return void given.release();
      lock = given;
      // The browser lets go whenever the page is hidden. It is asked again on the way back.
      given.addEventListener('release', () => {
        if (lock === given) lock = null;
      });
    } catch {
      // Low on battery, for one. The screen goes dark as it would anywhere else.
    } finally {
      asking = false;
      // Turned down because the page was out of sight just then: it is in sight again.
      if (again) {
        again = false;
        void ask();
      }
    }
  };
  page.addEventListener('visibilitychange', ask);
  void ask();

  return () => {
    wanted = false;
    page.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}
