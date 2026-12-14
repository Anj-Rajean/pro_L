import { JOURNEY } from '../data/journey'
import './journey.css'

export function JourneyScene({ index }: { index: number }) {
  const { house, name } = JOURNEY[index] ?? JOURNEY[0]
  return (
    <svg viewBox="0 0 600 500" data-stage={house} className="w-full rounded-2xl">
      <title>{name}</title>
      <defs>
        <linearGradient id="dusk" x2="0" y2="1">
          <stop stopColor="#829f9b" />
          <stop offset=".56" stopColor="#ffdfac" />
          <stop offset="1" stopColor="#bc7952" />
        </linearGradient>
        <linearGradient id="glass" x2=".3" y2="1">
          <stop stopColor="#142f31" />
          <stop offset="1" stopColor={house === 5 ? '#ffbd69' : '#829794'} />
        </linearGradient>
        <pattern id="cedar" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#a3643e" />
          <path d="M0 0V6" stroke="#522f25" strokeWidth="2" />
        </pattern>
      </defs>
      <rect width="600" height="500" fill="url(#dusk)" />
      <circle
        cx="445"
        cy="114"
        r="62"
        fill="#fff4cf"
        className="journey-sun"
        style={{ transform: `translateY(${index * 12}px)` }}
      />
      <path fill="#bf9974" d="M0 174Q110 182 261 258Q460 240 600 138V340H0Z" />
      <path fill="#65766a" d="M0 282Q200 192 380 242T600 202V350H0Z" />
      <path fill="#344f46" d="M0 216Q185 319 400 268T600 255V500H0Z" />
      {[20, 55, 80, 526, 566, 593].map((x, i) => (
        <path
          key={x}
          transform={`translate(${x} 337) scale(1 ${1.35 - (i % 4) * 0.22})`}
          fill="#203f39"
          d="M-2 0V-34Q-32-51 0-183Q30-55 2-34V0Z"
        />
      ))}
      <path fill="#988665" d="M0 355L600 322V500H0Z" />
      <path fill="#d6b990" d="M362 340H403L600 480V500H420Z" />
      <g fill="none" stroke="#fff4ce" strokeWidth="1.6" strokeLinejoin="round" opacity={house < 4 ? 1 : 0}>
        <path
          key={index}
          className="journey-sketch"
          pathLength="1"
          d="M91 338V228L360 206L515 236V338ZM165 221V139L360 112L472 154V228M360 112V338M184 219V150L340 130V207M115 337V240L340 224V338M240 338V230M268 140V213"
        />
      </g>
      {index === 1 && (
        <path fill="#fff4ce" opacity=".38" d="M92 228L360 206V338H92ZM165 222V139L360 112V206Z" />
      )}
      {index === 2 && (
        <path
          className="journey-sketch"
          pathLength="1"
          fill="none"
          stroke="#fff4ce"
          d="M76 96V350M68 112H86M68 338H86M90 80H515M91 72V88M360 72V88M515 72V88M529 96V350"
        />
      )}
      {index === 3 && (
        <path
          className="journey-sketch"
          pathLength="1"
          fill="none"
          stroke="#ffe4a9"
          strokeWidth="5"
          d="M115 337V240L340 224V338ZM184 219V150L340 130V207ZM370 225L450 239V338H370Z"
        />
      )}
      <g className="journey-layer" opacity={house >= 2 ? 1 : 0}>
        <path fill="#e8d9bb" d="M64 336H530L549 347H44Z" />
        <path fill="#493f34" d="M44 347H549V354H44Z" />
      </g>
      <g className="journey-layer" opacity={house >= 3 ? 1 : 0}>
        <path fill="#f6e5c7" d="M91 338V228L165 222V139L360 112V338Z" />
        <path fill="#a88969" d="M360 112L472 154V228L515 236V338H360Z" />
        <path fill="url(#glass)" d="M115 337V240L340 224V338ZM184 219V150L340 130V207Z" />
        <path fill="url(#cedar)" d="M370 225L450 239V338H370ZM186 151L236 144V217L186 220Z" />
        <path fill="#23302c" d="M377 338V249L415 254V338ZM465 338V254L495 259V338Z" />
        <path stroke="#283532" strokeWidth="5" d="M169 236V338M226 232V338M283 228V338M287 136V215" />
      </g>
      <g className="journey-layer" opacity={house >= 4 ? 1 : 0}>
        <path fill="#fff1d7" d="M74 220L361 196V215L74 237ZM149 129L361 98V117L149 147Z" />
        <path fill="#c5a686" d="M361 196L532 231V246L361 215ZM361 98L489 148V165L361 117Z" />
        <path stroke="#ffdfa1" strokeWidth="3" d="M118 242L338 226M240 146L337 133" />
      </g>
      <path fill="#132f2c" d="M0 390Q110 423 190 500H0ZM600 386Q508 454 502 500H600Z" />
      {/* Deux silhouettes de dos, le bras suit la construction. */}
      <g fill="#492b24">
        <path d="M147 392L151 359H177L179 394Z" />
        <path d="M144 340Q158 312 179 335L182 347L187 355L182 357Q182 380 159 372Z" />
        <path fill="#141e20" d="M149 369Q116 329 157 318Q182 316 183 340L170 338L163 357L157 353L159 366Z" />
        <path fill="#f0d4aa" d="M87 500L105 408Q108 391 147 381L174 385L213 400L217 500Z" />
        <path fill="#ba9067" d="M131 500L127 419L150 500ZM143 382L145 373L182 379L185 392Z" />
        <g key={index} className="journey-arm">
          <path d="M256 375L310 313L330 305L332 308L318 319L320 328L305 335L270 396Z" />
          <path fill="#ffe5bc" d="M186 393Q202 385 249 407L275 350L299 369L268 445Q262 458 199 443Z" />
        </g>
        <path fill="#b76e48" d="M210 500L224 436Q227 422 262 414H293Q330 423 334 450L345 500Z" />
        <path fill="#803f2c" d="M318 500L313 447L302 500Z" />
        <path fill="#211f20" d="M244 411Q235 352 273 353Q306 350 305 393L311 430Q290 447 238 428Z" />
        <circle fill="#211f20" cx="266" cy="354" r="18" />
        <path stroke="#dba86e" strokeWidth="3" d="M252 364L281 361" />
      </g>
    </svg>
  )
}
