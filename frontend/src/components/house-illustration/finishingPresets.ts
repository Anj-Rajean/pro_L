import { shade } from './illustrationUtils'
import type { FinishingLevel, FinishPreset, RoofType, Skin, Texture, WallMaterial } from './types'

/** Teintes fixes, identiques en mode clair et sombre : elles décrivent la maison, pas l'interface. */
const skin = (color: string, texture: Texture = 'none'): Skin => ({
  fill: [color, shade(color, 0.82)],
  texture,
})

const BRICK = '#b9694b'
const WOOD = '#b88456'
const STONE = '#b7ada0'
const CONCRETE = '#c7c9cb'
const ANTHRACITE = '#4a5057'

/** Façade principale selon la structure, puis selon la finition. */
const WALL: Record<WallMaterial, Record<FinishingLevel, Skin>> = {
  maconnerie_briques: {
    economique: skin(BRICK, 'brick'),
    standard: skin('#efe4d3'),
    haut_standing: skin('#f7f5f1'),
  },
  beton_arme: {
    economique: skin(CONCRETE),
    standard: skin('#f1eee8'),
    haut_standing: skin('#fbfaf8'),
  },
  bois: {
    economique: skin(WOOD, 'wood'),
    standard: skin('#c9965f', 'wood'),
    haut_standing: skin('#a8774c', 'wood'),
  },
  mixte: {
    economique: skin('#d9d2c6'),
    standard: skin('#eee6da'),
    haut_standing: skin('#f7f5f1'),
  },
}

/** Parement visible en haut standing : bois ou pierre, jamais ajouté ailleurs. */
const ACCENT: Record<WallMaterial, Skin> = {
  maconnerie_briques: skin(BRICK, 'brick'),
  beton_arme: skin(WOOD, 'wood'),
  bois: skin(ANTHRACITE),
  mixte: skin(STONE, 'stone'),
}

export function finishPreset(wall: WallMaterial, finish: FinishingLevel): FinishPreset {
  const base = WALL[wall][finish]
  if (finish === 'economique')
    return {
      wall: base,
      accent: null,
      plinth: null,
      band: { color: shade(base.fill[0], 0.88), height: 0.04 },
      window: { width: 0.5, height: 0.6, sill: 0, trim: null, frame: '#5b6168' },
      door: { color: '#8a6446', frame: '#5b4330', width: 0.42, sidelight: false },
    }
  if (finish === 'standard')
    return {
      wall: base,
      accent: null,
      plinth: skin(wall === 'bois' ? '#8f8a83' : '#a59d92'),
      band: { color: '#ffffff', height: 0.08 },
      window: { width: 0.56, height: 0.7, sill: 0.05, trim: '#ffffff', frame: '#40464d' },
      door: { color: '#7a4f33', frame: '#ffffff', width: 0.46, sidelight: false },
    }
  return {
    wall: base,
    accent: ACCENT[wall],
    plinth: skin('#6d7075'),
    band: { color: ANTHRACITE, height: 0.1 },
    window: { width: 0.7, height: 1.0, sill: 0, trim: null, frame: '#2c3136' },
    door: { color: '#3b2d24', frame: '#2c3136', width: 0.5, sidelight: true },
  }
}

/** Mixte : rez-de-chaussée en briques apparentes, étages enduits. */
export function groundSkin(wall: WallMaterial, finish: FinishingLevel, preset: FinishPreset): Skin {
  return wall === 'mixte' && finish !== 'haut_standing' ? skin(BRICK, 'brick') : preset.wall
}

export const ROOF_COLORS: Record<RoofType, { slope: string; dark: string; line: string; edge: string }> = {
  tole: { slope: '#8a959e', dark: '#6b757e', line: '#66717a', edge: '#4f5860' },
  tuiles: { slope: '#b4603f', dark: '#8d4a31', line: '#91492f', edge: '#5e3022' },
  dalle: { slope: '#cfd1d4', dark: '#b4b7bb', line: '#a9acb1', edge: '#8e9197' },
}

export const GLASS = ['#a9cfd2', '#86afb3'] as const
