/** Valeurs réelles de l'application (CaracteristiqueConstruction). */
export type FinishingLevel = 'economique' | 'standard' | 'haut_standing'
export type RoofType = 'tole' | 'tuiles' | 'dalle'
export type WallMaterial = 'maconnerie_briques' | 'beton_arme' | 'bois' | 'mixte'
/** Forme dessinée. L'application ne connaît que le matériau : la forme en découle, sauf choix explicite. */
export type RoofShape = 'flat' | 'terrace' | 'shed' | 'gable' | 'hip'
export type IllustrationSize = 'small' | 'medium' | 'large'
export type Texture = 'none' | 'brick' | 'wood' | 'stone'

export interface HouseSpec {
  /** Surface habitable, tous niveaux confondus (m²). */
  surface: number
  /** Nombre de niveaux : 1 pour un RDC, 5 pour un R+4. */
  floorCount: number
  finishingLevel: FinishingLevel
  roofType: RoofType
  roofShape?: RoofShape
  wallMaterial: WallMaterial
  /** Surface du terrain (m²), si elle est connue. */
  landArea?: number | null
}

export type Point = readonly [x: number, y: number, z: number]
export type Range = readonly [from: number, to: number]
/** Façade avant gauche (le long de x, en y = y1) ou avant droite (le long de y, en x = x1). */
export type Side = 'left' | 'right'

export interface Box {
  x: Range
  y: Range
  z: Range
}

/** Teintes d'une façade : partie éclairée puis partie à l'ombre. */
export interface Skin {
  fill: readonly [lit: string, shade: string]
  texture: Texture
}

export interface FinishPreset {
  wall: Skin
  /** Parement d'accent sur une travée (haut standing), soubassement (standard). */
  accent: Skin | null
  plinth: Skin | null
  band: { color: string; height: number }
  window: { width: number; height: number; sill: number; trim: string | null; frame: string }
  door: { color: string; frame: string; width: number; sidelight: boolean }
}

export interface Frame {
  project: (p: Point) => readonly [number, number]
}
