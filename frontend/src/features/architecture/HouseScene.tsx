import { useMemo, useRef, useEffect } from 'react'
import { Canvas, useThree, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import {
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  MathUtils,
  NoToneMapping,
  PCFShadowMap,
} from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import { RotateCcw, Minus, Plus } from 'lucide-react'
import { gsap, prefersReducedMotion } from '@/lib/motion'
import { mesh } from './geometry'
import { layout, type Design } from './models'

// Le GLB est un seul objet. Ses primitives sont identifiées par les noms des matériaux Blender.
const paving = ['edf1f3', 'f4c979', 'b8c5cf', 'd0d8de', 'd88160']
const foliage = ['91aa84', '537c69', '74927a', '658367']
const tiles = ['c95b39', 'd87350']
function useParts() {
  const { scene } = useGLTF('/IOLTY-Maison.glb')
  return useMemo(() => {
    const parts: Mesh[] = []
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const obj: Mesh = node as Mesh
      if (!(obj.material instanceof MeshStandardMaterial)) return
      const name = obj.material.name
      if ([...paving, ...foliage, ...tiles].includes(name)) parts.push(obj)
      // Les troncs partagent le matériau des menuiseries. Isoler les triangles hors façade.
      if (name === '9f5d40') {
        const geo = obj.geometry.clone()
        const pos = geo.getAttribute('position')
        const index = geo.getIndex()
        const keep: number[] = []
        if (index)
          for (let i = 0; i < index.count; i += 3) {
            const a = index.getX(i)
            if (Math.abs(pos.getX(a)) > 3) keep.push(a, index.getX(i + 1), index.getX(i + 2))
          }
        geo.setIndex(keep)
        parts.push(new Mesh(geo, obj.material))
      }
    })
    return parts
  }, [scene])
}

function build(design: Design) {
  const { data, top, yard, size } = mesh({ ...design, useAsset: true })
  const positions = new Float32Array((data.length / 10) * 3)
  const normals = new Float32Array(positions.length)
  const colors = new Float32Array(positions.length)
  const color = new Color()
  for (let i = 0, j = 0; i < data.length; i += 10, j += 3) {
    positions.set(data.subarray(i, i + 3), j)
    normals.set(data.subarray(i + 3, i + 6), j)
    color
      .fromArray(data, i + 6)
      .convertSRGBToLinear()
      .toArray(colors, j)
  }
  return { positions, normals, colors, top, yard, size }
}
function Model({ design }: { design: Design }) {
  const parts = useParts()
  const { positions, normals, colors, top, yard, size } = useMemo(() => build(design), [design])
  const { width, height } = useThree((state) => state.size)
  const root = useRef<Group>(null)
  const scale = Math.min(width / (size * 1.62 + 3), height / (top + yard * 0.5 + 1)) / 15
  const offset = -top * 0.41 * scale
  const initialized = useRef(false)
  const smoothed = useRef({ width: 0, height: 0 })
  const span = Math.sqrt(design.form.surface / design.form.levels)

  useFrame(({ invalidate }, dt) => {
    const group = root.current
    if (!group) return
    const t = !initialized.current || prefersReducedMotion() ? 1 : 1 - Math.exp(-14 * Math.min(dt, 0.05))
    initialized.current = true
    const current = smoothed.current
    current.width = MathUtils.lerp(current.width, span * scale, t)
    current.height = MathUtils.lerp(current.height, top * scale, t)
    group.scale.set(current.width / span, current.height / top, current.width / span)
    group.position.y = MathUtils.lerp(group.position.y, offset, t)
    if (
      Math.abs(scale - group.scale.x) +
        Math.abs(scale - group.scale.y) +
        Math.abs(offset - group.position.y) >
      0.001
    )
      invalidate()
  })
  const main = layout(design.plan, design.form.surface, design.form.levels, design.ratio)[0]
  if (!main) return null
  const tiled = design.plan.feature === 'gallery' && design.form.roof_type === 'tuiles'
  const eaves = 0.36 + design.form.levels * design.height
  const solar = design.solar === 'hybride_3kva' ? 2 : design.solar === 'autonomie_lithium_complete' ? 4 : 0
  return (
    <group ref={root}>
      <mesh castShadow receiveShadow>
        <bufferGeometry key={positions.length} onUpdate={(g) => g.computeBoundingSphere()}>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="attributes-normal" args={[normals, 3]} />
          <bufferAttribute attach="attributes-color" args={[colors, 3]} />
        </bufferGeometry>
        <meshStandardMaterial vertexColors side={DoubleSide} roughness={0.8} />
      </mesh>
      {parts.map((part) => {
        if (Array.isArray(part.material)) return null
        const name = part.material.name
        if (tiles.includes(name)) {
          if (!tiled) return null
          const sy = (top - eaves - 0.24) / 2
          return (
            <mesh
              key={name}
              geometry={part.geometry}
              material={part.material}
              castShadow
              receiveShadow
              scale={[main.w / 5.1, sy, main.d / 3.35]}
              position={[0, eaves - 4.03 * sy, 0]}
            />
          )
        }
        const ground = paving.includes(name)
        return (
          <mesh
            key={name}
            geometry={part.geometry}
            material={part.material}
            castShadow={!ground}
            receiveShadow
            scale={[yard / 10.1, ground ? 1 : Math.min(1.55, yard / 12), yard / 10.1]}
            position={[0, -0.14, 0]}
          />
        )
      })}
      {Array.from({ length: solar }, (_, i) => (
        <mesh
          key={i}
          castShadow
          position={[-yard * 0.35 + i * 1.09, 0.88, -yard * 0.37]}
          rotation={[-0.43, 0, 0]}
        >
          <boxGeometry args={[1.04, 0.09, 1.65]} />
          <meshStandardMaterial color="#285171" metalness={0.2} />
        </mesh>
      ))}
      {solar > 0 && (
        <mesh position={[-yard * 0.35 + (solar - 1) * 0.545, 0.35, -yard * 0.37]}>
          <boxGeometry args={[solar, 0.7, 0.24]} />
          <meshStandardMaterial color="#56616b" />
        </mesh>
      )}
    </group>
  )
}

const MIN_ZOOM = 7
const MAX_ZOOM = 54
const STRETCH = 0.12

export default function HouseScene({ design }: { design: Design }) {
  const controls = useRef<Controls>(null)
  const spring = useRef<gsap.core.Tween>(null)
  useEffect(() => {
    controls.current?.reset()
  }, [design.plan])
  useEffect(
    () => () => {
      spring.current?.kill()
    },
    [],
  )
  /** Le zoom dépasse un peu sa limite, puis y revient : on sent le bout au lieu d'un bouton muet. */
  function settle() {
    const c = controls.current
    if (!c) return
    const limit = MathUtils.clamp(c.object.zoom, MIN_ZOOM, MAX_ZOOM)
    if (limit === c.object.zoom) return
    spring.current?.kill()
    spring.current = gsap.to(c.object, {
      zoom: limit,
      duration: prefersReducedMotion() ? 0 : 0.35,
      ease: 'power3.out',
      onUpdate: () => {
        c.object.updateProjectionMatrix()
        c.dispatchEvent({ type: 'change', target: c })
      },
    })
  }
  function zoom(factor: number) {
    const c = controls.current
    if (!c) return
    spring.current?.kill()
    c.object.zoom = MathUtils.clamp(
      c.object.zoom * factor,
      MIN_ZOOM * (1 - STRETCH),
      MAX_ZOOM * (1 + STRETCH),
    )
    c.object.updateProjectionMatrix()
    c.dispatchEvent({ type: 'change', target: c })
    settle()
  }
  return (
    <>
      <Canvas
        className="house-canvas"
        orthographic
        camera={{ position: [14, 11, 23], zoom: 15, near: 0.1, far: 120 }}
        shadows={{ type: PCFShadowMap }}
        dpr={[1, 1.5]}
        frameloop="demand"
        gl={{ antialias: true, toneMapping: NoToneMapping }}
        role="img"
        aria-label="Maison 3D interactive, glissez pour tourner et pincez pour zoomer"
      >
        <hemisphereLight intensity={1.8} color="#fffaf4" groundColor="#bfcee1" />
        <directionalLight
          position={[-9, 18, 12]}
          intensity={2.25}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-20}
          shadow-camera-right={20}
          shadow-camera-top={20}
          shadow-camera-bottom={-20}
          shadow-normalBias={0.035}
        />
        <Model design={design} />
        <OrbitControls
          ref={controls}
          enablePan={false}
          enableDamping={!prefersReducedMotion()}
          minZoom={MIN_ZOOM * (1 - STRETCH)}
          maxZoom={MAX_ZOOM * (1 + STRETCH)}
          onEnd={settle}
          maxPolarAngle={Math.PI * 0.49}
        />
      </Canvas>
      <div className="absolute right-2 bottom-2 flex">
        {(
          [
            [Minus, 'Réduire', 0.8],
            [RotateCcw, 'Recentrer', 0],
            [Plus, 'Agrandir', 1.25],
          ] as const
        ).map(([Icon, label, factor]) => (
          <button
            type="button"
            className="text-label-2 hover:text-label hover:bg-fill grid size-11 place-items-center rounded-lg"
            key={label}
            aria-label={label}
            onClick={() => (factor ? zoom(factor) : controls.current?.reset())}
          >
            <Icon size={17} />
          </button>
        ))}
      </div>
    </>
  )
}
