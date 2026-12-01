import type { TeamKey } from '../engine/types';

export type BallparkArchetype = 'dome' | 'glassRoof' | 'coastalNight' | 'classicTurf';

export interface BallparkSpec {
  name: string;
  archetype: BallparkArchetype;
  surfaceLabel: string;
  grassColor: string;
  dirtColor: string;
  dirtStroke: string;
  fenceColor: string;
  fenceWidth: number;
  /** SVG path from left foul pole (0, y) around center to right foul pole (100, y). */
  fencePath: string;
  /** Fair territory polygon matching fencePath down to home plate (50, 92). */
  fairPath: string;
}

export const BALLPARKS: Record<TeamKey, BallparkSpec> = {
  giants: {
    name: '水道橋ビッグエッグ',
    archetype: 'dome',
    surfaceLabel: 'ドーム・人工芝',
    grassColor: '#16462d',
    dirtColor: 'rgb(184 132 78 / 68%)',
    dirtStroke: 'rgb(220 178 124 / 50%)',
    fenceColor: '#2563eb',
    fenceWidth: 1.05,
    fencePath: 'M 0 8 Q 50 -21 100 8',
    fairPath: 'M 50 92 L 0 8 Q 50 -21 100 8 Z',
  },
  tigers: {
    name: '西宮アイビースタジアム',
    archetype: 'classicTurf',
    surfaceLabel: '屋外・天然芝／黒土',
    grassColor: '#1b4d25',
    dirtColor: 'rgb(52 46 43 / 84%)',
    dirtStroke: 'rgb(120 110 100 / 55%)',
    fenceColor: '#2e7d32',
    fenceWidth: 1.0,
    fencePath: 'M 0 6 Q 50 -25 100 6',
    fairPath: 'M 50 92 L 0 6 Q 50 -25 100 6 Z',
  },
  baystars: {
    name: '港町ベイサイドスタジアム',
    archetype: 'coastalNight',
    surfaceLabel: '屋外・浜風ナイター',
    grassColor: '#154734',
    dirtColor: 'rgb(176 126 74 / 68%)',
    dirtStroke: 'rgb(214 176 122 / 48%)',
    fenceColor: '#1d4ed8',
    fenceWidth: 1.25,
    fencePath: 'M 0 9 L 22 -3 L 50 -8 L 78 -3 L 100 9',
    fairPath: 'M 50 92 L 0 9 L 22 -3 L 50 -8 L 78 -3 L 100 9 Z',
  },
  dragons: {
    name: '尾張セントラルドーム',
    archetype: 'dome',
    surfaceLabel: 'ドーム・高フェンス',
    grassColor: '#133e2b',
    dirtColor: 'rgb(166 118 74 / 66%)',
    dirtStroke: 'rgb(205 165 118 / 46%)',
    fenceColor: '#3b82f6',
    fenceWidth: 1.65,
    fencePath: 'M 0 6 Q 50 -26 100 6',
    fairPath: 'M 50 92 L 0 6 Q 50 -26 100 6 Z',
  },
  carp: {
    name: '鯉城レッドブリックパーク',
    archetype: 'classicTurf',
    surfaceLabel: '屋外・天然芝／左右非対称',
    grassColor: '#1e5328',
    dirtColor: 'rgb(88 64 50 / 78%)',
    dirtStroke: 'rgb(156 124 98 / 50%)',
    fenceColor: '#dc2626',
    fenceWidth: 1.1,
    fencePath: 'M 0 8 C 22 -14, 74 -20, 100 7',
    fairPath: 'M 50 92 L 0 8 C 22 -14, 74 -20, 100 7 Z',
  },
  swallows: {
    name: '外苑ナイターパーク',
    archetype: 'coastalNight',
    surfaceLabel: '屋外・都市型ナイター',
    grassColor: '#17482f',
    dirtColor: 'rgb(174 128 80 / 66%)',
    dirtStroke: 'rgb(214 176 122 / 48%)',
    fenceColor: '#10b981',
    fenceWidth: 0.95,
    fencePath: 'M 0 10 Q 50 -17 100 10',
    fairPath: 'M 50 92 L 0 10 Q 50 -17 100 10 Z',
  },
  hawks: {
    name: '博多シーホークドーム',
    archetype: 'dome',
    surfaceLabel: '開閉式ドーム・テラス付',
    grassColor: '#16472e',
    dirtColor: 'rgb(178 128 76 / 68%)',
    dirtStroke: 'rgb(218 176 120 / 48%)',
    fenceColor: '#f59e0b',
    fenceWidth: 1.15,
    fencePath: 'M 0 8 L 16 0 Q 50 -18 84 0 L 100 8',
    fairPath: 'M 50 92 L 0 8 L 16 0 Q 50 -18 84 0 L 100 8 Z',
  },
  eagles: {
    name: '杜の都クリムゾンパーク',
    archetype: 'classicTurf',
    surfaceLabel: '屋外・天然芝',
    grassColor: '#1c4e27',
    dirtColor: 'rgb(112 80 58 / 74%)',
    dirtStroke: 'rgb(176 140 108 / 48%)',
    fenceColor: '#ef4444',
    fenceWidth: 1.05,
    fencePath: 'M 0 8 C 20 -20, 78 -16, 100 8',
    fairPath: 'M 50 92 L 0 8 C 20 -20, 78 -16, 100 8 Z',
  },
  marines: {
    name: '幕張マリンブリーズスタジアム',
    archetype: 'coastalNight',
    surfaceLabel: '屋外・海風ラグーン',
    grassColor: '#154431',
    dirtColor: 'rgb(168 122 76 / 66%)',
    dirtStroke: 'rgb(210 170 120 / 46%)',
    fenceColor: '#60a5fa',
    fenceWidth: 1.15,
    fencePath: 'M 0 8 L 18 -1 Q 50 -19 82 -1 L 100 8',
    fairPath: 'M 50 92 L 0 8 L 18 -1 Q 50 -19 82 -1 L 100 8 Z',
  },
  lions: {
    name: '狭山フォレストドーム',
    archetype: 'glassRoof',
    surfaceLabel: '半屋外ドーム・人工芝',
    grassColor: '#14432d',
    dirtColor: 'rgb(164 118 74 / 66%)',
    dirtStroke: 'rgb(208 168 118 / 46%)',
    fenceColor: '#38bdf8',
    fenceWidth: 1.05,
    fencePath: 'M 0 8 Q 50 -21 100 8',
    fairPath: 'M 50 92 L 0 8 Q 50 -21 100 8 Z',
  },
  buffaloes: {
    name: '浪速スカイリングドーム',
    archetype: 'dome',
    surfaceLabel: 'ドーム・高フェンス',
    grassColor: '#143f2b',
    dirtColor: 'rgb(162 118 78 / 66%)',
    dirtStroke: 'rgb(206 168 122 / 46%)',
    fenceColor: '#d4af37',
    fenceWidth: 1.45,
    fencePath: 'M 0 7 Q 50 -24 100 7',
    fairPath: 'M 50 92 L 0 7 Q 50 -24 100 7 Z',
  },
  fighters: {
    name: '北広島グラスルーフパーク',
    archetype: 'glassRoof',
    surfaceLabel: '開閉式天然芝・ガラス壁',
    grassColor: '#1d522a',
    dirtColor: 'rgb(148 102 64 / 74%)',
    dirtStroke: 'rgb(198 154 108 / 50%)',
    fenceColor: '#34d399',
    fenceWidth: 1.15,
    fencePath: 'M 0 9 L 20 -2 L 46 -10 L 78 -4 L 100 8',
    fairPath: 'M 50 92 L 0 9 L 20 -2 L 46 -10 L 78 -4 L 100 8 Z',
  },
};

export const ballparkFor = (teamKey: TeamKey): BallparkSpec => BALLPARKS[teamKey];
