import type { MapName } from '@air-combat/shared';

// Pliki graficzne każdej mapy i miejsce na jej scenę menu. Kształt terenu, strefę i lotnisko opisuje `GameMap` w shared.

export interface MapFiles {
  /** Różnica wysokości rysowanego gruntu względem siatki gry (island-relief.ts). */
  readonly relief: string;
  /** Skała i piarg dla rozmieszczenia roślin (`GroundCover`). */
  readonly cover: string;
  /** Normalne gruntu; `sizeK` = bok obrazu w tysiącach pikseli: 2, 4 albo 8. */
  normals(sizeK: number): string;
  readonly masks: string;
  readonly light: string;
  /** Lotnisko, port i skały, już ustawione na terenie. */
  readonly groundModel: string;
  /** Spis tych obiektów: skały w morzu dostają pianę, a wokół budynków nie rośnie trawa. */
  readonly groundList: string;
  /** Stanowisko postojowe z menu. */
  readonly apron: string;
  /** Środek stanowiska w świecie [m]: tu patrzy kamera menu, zanim wczyta się plik. */
  readonly apronAt: { readonly x: number; readonly z: number };
}

export const MAP_FILES: Record<MapName, MapFiles> = {
  island: {
    relief: '/textures/terrain/island-height-v2.bin',
    cover: '/textures/terrain/island-cover-v2.bin',
    normals: (sizeK) => `/textures/terrain/island-normal-${String(sizeK)}k-v3.avif`,
    masks: '/textures/terrain/island-masks-v3.avif',
    light: '/textures/terrain/island-light-v4.avif',
    groundModel: '/models/ground/ground-v3.glb',
    groundList: '/models/ground/ground.json',
    apron: '/models/ground/apron-v1.glb',
    apronAt: { x: 25, z: -3412 },
  },
};
