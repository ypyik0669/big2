import { Component, type ReactNode } from 'react';
import { useLang } from '../lang.tsx';
import { NoPicture } from '../stage/afresh.ts';

/**
 * The 3D table is fetched when it is needed, and a phone can lose its signal just then. Or the phone has taken the
 * picture of the table away twice within a minute (`useScene`), and has none to give.
 */
export class TableBoundary extends Component<{ children: ReactNode }, { failed: 'play.failed' | 'play.noPicture' | null }> {
  state = { failed: null };
  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof NoPicture ? 'play.noPicture' : 'play.failed' };
  }
  render() {
    return this.state.failed ? <NoTable why={this.state.failed} /> : this.props.children;
  }
}

function NoTable({ why }: { why: 'play.failed' | 'play.noPicture' }) {
  const { t } = useLang();
  return (
    <div className="page page-centered">
      <p className="lead">{t(why)}</p>
      {/* A failed import is not tried again by the browser. The server has the game, so nothing is lost. */}
      <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
        {t('play.retry')}
      </button>
    </div>
  );
}
