/** États de la maison, du terrain nu aux finitions. */
export const HOUSE = { terrain: 0, plan: 1, fondations: 2, murs: 3, toiture: 4, finie: 5 } as const

export type Range = readonly [from: number, to: number]
export type Material = 'blanc' | 'anthracite' | 'bois' | 'brique' | 'beton'
export type Roof = 'tole' | 'tuiles' | 'dalle'
/** Élément posé sur une façade : étendue horizontale puis verticale, dans les unités du modèle. */
export type Opening = readonly [
  kind: 'verre' | 'porte' | 'garage' | 'ombre' | Material,
  along: Range,
  z: Range,
]

export interface Volume {
  x: Range
  y: Range
  z: Range
  wall: Material
  roof?: Roof
  /** Façade avant gauche (le long de x) et avant droite (le long de y). */
  left?: Opening[]
  right?: Opening[]
  solar?: boolean
}
/** Garde-corps vitré sur les bords avant d'une terrasse. */
export interface Rail {
  rail: 'gauche' | 'deux'
  x: Range
  y: Range
  z: number
}
export interface HouseModel {
  /** Du fond vers l'avant et du bas vers le haut : chaque élément recouvre les précédents. */
  parts: (Volume | Rail)[]
  pool?: { x: Range; y: Range }
  deck?: { x: Range; y: Range }
  trees?: { x: number; y: number; size: number }[]
}

const GROUND: Range = [0.3, 2.9]
const UPPER: Range = [3.2, 5.8]

/** Modèles contemporains, un par partie de la page. */
export const MODELS = {
  /** Étage en porte-à-faux, piscine. */
  villa: {
    parts: [
      {
        x: [-3.6, 1.9],
        y: [-2.5, 0.9],
        z: GROUND,
        wall: 'blanc',
        roof: 'dalle',
        left: [
          ['verre', [-3.2, 0.3], [0.3, 2.6]],
          ['porte', [0.8, 1.6], [0.3, 2.5]],
          ['ombre', [-1.4, 1.9], [2.45, 2.9]],
        ],
      },
      {
        x: [1.9, 3.7],
        y: [-2.5, 0.9],
        z: GROUND,
        wall: 'anthracite',
        left: [['ombre', [1.9, 3.7], [2.45, 2.9]]],
        right: [['garage', [-1.9, 0.4], [0.3, 2.3]]],
      },
      { rail: 'gauche', x: [-3.6, -1.5], y: [-2.5, 0.9], z: 3.2 },
      {
        x: [-1.4, 3.9],
        y: [-2.6, 1.8],
        z: [2.9, 5.8],
        wall: 'blanc',
        roof: 'dalle',
        left: [
          ['bois', [-1.4, 0.2], [2.9, 5.8]],
          ['verre', [0.6, 3.5], [3.4, 5.4]],
        ],
        right: [['verre', [-1.9, 0.9], [3.9, 5.1]]],
      },
    ],
    deck: { x: [-3.9, 0.8], y: [0.9, 3.8] },
    pool: { x: [-3.5, 0.3], y: [2, 3.5] },
    trees: [
      { x: 3.6, y: 3.2, size: 18 },
      { x: 4.4, y: -3.4, size: 26 },
    ],
  },
  /** Étage en retrait sur une grande terrasse. */
  terrasses: {
    parts: [
      {
        x: [-3.4, 3.4],
        y: [-2.4, 2.2],
        z: GROUND,
        wall: 'blanc',
        roof: 'dalle',
        left: [
          ['verre', [-3, -0.5], [0.3, 2.5]],
          ['porte', [0, 0.8], [0.3, 2.4]],
          ['bois', [1.2, 3.4], [0.3, 2.9]],
        ],
        right: [['verre', [-1.8, 1.4], [0.9, 2.3]]],
      },
      {
        x: [-3.2, 1],
        y: [-2.2, 0.5],
        z: UPPER,
        wall: 'anthracite',
        roof: 'dalle',
        left: [['verre', [-2.7, 0.4], [3.2, 5.4]]],
        right: [['verre', [-1.7, 0], [3.2, 5.3]]],
      },
      { rail: 'deux', x: [-3.4, 3.4], y: [-2.4, 2.2], z: 3.2 },
    ],
    trees: [
      { x: -4.2, y: 3.2, size: 26 },
      { x: 4.3, y: 2.9, size: 16 },
    ],
  },
  /** Briques apparentes, toit à une pente et aile basse équipée de panneaux solaires. */
  brique: {
    parts: [
      {
        x: [-3.2, 0.9],
        y: [-2.4, 2],
        z: [0.3, 5.5],
        wall: 'brique',
        roof: 'tole',
        left: [
          ['verre', [-2.7, -0.4], [0.3, 2.5]],
          ['verre', [-2.7, -1.6], [3.3, 5]],
          ['verre', [-1.1, 0.4], [3.3, 5]],
          ['porte', [0, 0.7], [0.3, 2.4]],
        ],
        right: [['verre', [-1.5, 1.2], [3.7, 4.9]]],
      },
      {
        x: [0.9, 4],
        y: [-2, 1.3],
        z: GROUND,
        wall: 'blanc',
        roof: 'dalle',
        solar: true,
        left: [['verre', [1.4, 3.6], [0.3, 2.4]]],
        right: [['verre', [-1.4, 0.6], [1, 2.3]]],
      },
    ],
    trees: [
      { x: -4.2, y: 3.1, size: 28 },
      { x: 3.2, y: 3.2, size: 16 },
    ],
  },
  /** Plain-pied en L autour d'un patio. */
  patio: {
    parts: [
      {
        x: [-3.8, 3.8],
        y: [-2.8, -0.2],
        z: GROUND,
        wall: 'blanc',
        roof: 'dalle',
        solar: true,
        left: [['verre', [-0.7, 3.3], [0.3, 2.5]]],
        right: [['verre', [-2.2, -0.8], [0.9, 2.3]]],
      },
      {
        x: [-3.8, -1.2],
        y: [-0.2, 3],
        z: GROUND,
        wall: 'bois',
        roof: 'dalle',
        left: [['verre', [-3.3, -1.7], [0.9, 2.4]]],
        right: [['verre', [0.3, 2.5], [0.3, 2.5]]],
      },
    ],
    deck: { x: [-1.2, 3.8], y: [-0.2, 1.4] },
    trees: [{ x: 2.6, y: 3, size: 26 }],
  },
  /** Cube compact pour petit terrain. */
  cube: {
    parts: [
      {
        x: [-2.3, 2.3],
        y: [-2.3, 2.3],
        z: [0.3, 5.7],
        wall: 'anthracite',
        roof: 'dalle',
        left: [
          ['bois', [-2.3, 0.2], [0.3, 2.9]],
          ['porte', [-0.9, -0.1], [0.3, 2.4]],
          ['verre', [0.6, 1.9], [0.3, 5.2]],
          ['verre', [-1.8, -0.2], [3.6, 5.1]],
        ],
        right: [
          ['verre', [-1.8, 0.2], [0.9, 2.4]],
          ['verre', [0.2, 1.8], [3.5, 5.1]],
        ],
      },
    ],
    trees: [
      { x: -3.7, y: 3, size: 24 },
      { x: 4, y: -2.4, size: 28 },
    ],
  },
  /** Séjour surélevé : l'étage repose sur des poteaux, la voiture passe dessous. */
  pilotis: {
    parts: [
      {
        x: [-3.4, -0.6],
        y: [-2, 1.6],
        z: GROUND,
        wall: 'beton',
        left: [['porte', [-2.4, -1.5], [0.3, 2.4]]],
      },
      { x: [3, 3.25], y: [-2, -1.75], z: GROUND, wall: 'anthracite' },
      { x: [3, 3.25], y: [1.5, 1.75], z: GROUND, wall: 'anthracite' },
      { x: [0.9, 1.15], y: [1.5, 1.75], z: GROUND, wall: 'anthracite' },
      {
        x: [-3.8, 3.8],
        y: [-2.4, 2.1],
        z: [2.9, 5.8],
        wall: 'bois',
        roof: 'dalle',
        left: [
          ['blanc', [-3.8, 3.8], [2.9, 3.3]],
          ['verre', [-3.2, 1.6], [3.4, 5.4]],
          ['verre', [2.2, 3.4], [4, 5.4]],
        ],
        right: [
          ['blanc', [-2.4, 2.1], [2.9, 3.3]],
          ['verre', [-1.7, 1.4], [3.4, 5.4]],
        ],
      },
    ],
    trees: [{ x: -4.2, y: 3.2, size: 22 }],
  },
  /** Longère contemporaine : pignon vitré, toiture sombre. */
  longere: {
    parts: [
      {
        x: [-3.6, 2.6],
        y: [-1.9, 1.9],
        z: [0.3, 3.1],
        wall: 'blanc',
        roof: 'tuiles',
        left: [
          ['verre', [-3, -0.8], [0.3, 2.4]],
          ['porte', [-0.2, 0.6], [0.3, 2.3]],
          ['verre', [1.1, 2.2], [0.9, 2.4]],
        ],
        right: [['verre', [-1.4, 1.4], [0.3, 2.9]]],
      },
    ],
    deck: { x: [2.6, 4.5], y: [-1.9, 1.9] },
    trees: [
      { x: -4.2, y: 3.1, size: 24 },
      { x: 3.4, y: 3.2, size: 16 },
    ],
  },
  /** Trois niveaux décalés. */
  etages: {
    parts: [
      {
        x: [-3.4, 2.6],
        y: [-2.4, 1.8],
        z: GROUND,
        wall: 'blanc',
        roof: 'dalle',
        left: [
          ['verre', [-3, -0.4], [0.3, 2.5]],
          ['porte', [0.2, 1], [0.3, 2.4]],
        ],
        right: [['verre', [-1.8, 1], [0.9, 2.3]]],
      },
      {
        x: [-1.6, 3.8],
        y: [-2.4, 2],
        z: UPPER,
        wall: 'bois',
        roof: 'dalle',
        left: [['verre', [-1, 2.6], [3.6, 5.4]]],
        right: [['verre', [-1.6, 1.4], [3.8, 5.2]]],
      },
      {
        x: [-1.4, 1.6],
        y: [-2.2, 0.6],
        z: [6.1, 8.5],
        wall: 'anthracite',
        roof: 'dalle',
        left: [['verre', [-0.9, 1.1], [6.1, 8.1]]],
        right: [['verre', [-1.6, 0], [6.6, 8]]],
      },
    ],
  },
} satisfies Record<string, HouseModel>
