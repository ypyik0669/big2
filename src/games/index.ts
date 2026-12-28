/** The games that are ready to be played. Big 2 has rooms and a screen of its own. */
import { banluck } from './banluck/index.ts';
import { fishprawn } from './fishprawn/index.ts';
import type { AnyGame, GameId } from './game.ts';
import { gate } from './gate/index.ts';
import { my3, sg4 } from './mahjong/index.ts';
import { niuniu } from './niuniu/index.ts';
import { pokdeng } from './pokdeng/index.ts';
import { poker } from './poker/index.ts';
import { sangong } from './sangong/index.ts';
import { thirteen } from './thirteen/index.ts';
import { turtle } from './turtle/index.ts';

export const GAMES: Partial<Record<GameId, AnyGame>> = { gate, my3, sg4, banluck, niuniu, sangong, thirteen, turtle, fishprawn, pokdeng, poker };
