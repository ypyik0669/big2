const KEY = 'big2.lastGame';

/** The game this player sat down to last, kept on the phone: the lobby puts it first. */
export function rememberGame(game: string): void {
  try {
    localStorage.setItem(KEY, game);
  } catch {
    // The lobby keeps its usual order.
  }
}

export function lastGame(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
