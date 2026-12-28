import type { PlayerInfo, RoomView, TableResult, TableView } from '../../shared/protocol.ts';
import { useLang } from '../lang.tsx';
import { CardTable } from './CardTable.tsx';
import { banluckDef } from './defs/banluck.tsx';
import { niuniuDef } from './defs/niuniu.tsx';
import { pokdengDef } from './defs/pokdeng.tsx';
import { pokerDef } from './defs/poker.tsx';
import { sangongDef } from './defs/sangong.tsx';
import { FishPrawnTable } from './FishPrawnTable.tsx';
import { GateTable } from './GateTable.tsx';
import { MahjongTable } from './MahjongTable.tsx';
import { leaveTable } from './parts.tsx';
import { ThirteenTable } from './ThirteenTable.tsx';
import { TurtleTable } from './TurtleTable.tsx';
import './play.css';

export interface PlayProps {
  /** Null once this player has no seat here any more: only the end is left to be seen. */
  room: RoomView | null;
  table: TableView;
  result: TableResult | null;
  player: PlayerInfo;
  clockSkew: number;
  /** What the player has answered, until the server has taken it in. */
  answer: { ask: number; move: unknown } | null;
}

export default function PlayTable(props: PlayProps) {
  switch (props.table.game) {
    case 'gate':
      return <GateTable {...props} />;
    case 'my3':
    case 'sg4':
      return <MahjongTable {...props} />;
    case 'banluck':
      return <CardTable {...props} def={banluckDef} />;
    case 'pokdeng':
      return <CardTable {...props} def={pokdengDef} />;
    case 'sangong':
      return <CardTable {...props} def={sangongDef} />;
    case 'niuniu':
      return <CardTable {...props} def={niuniuDef} />;
    case 'poker':
      return <CardTable {...props} def={pokerDef} />;
    case 'thirteen':
      return <ThirteenTable {...props} />;
    case 'turtle':
      return <TurtleTable {...props} />;
    case 'fishprawn':
      return <FishPrawnTable {...props} />;
    default:
      return <Newer />;
  }
}

/** A game that came after this page was opened, and that it cannot draw. Loading the page again brings the game as it is now; and there is a way out. */
function Newer() {
  const { t } = useLang();
  return (
    <div className="page page-centered">
      <p className="lead">{t('play.newer')}</p>
      <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
        {t('play.retry')}
      </button>
      <button type="button" className="btn btn-plain" onClick={() => leaveTable()}>
        {t('room.leave')}
      </button>
    </div>
  );
}
