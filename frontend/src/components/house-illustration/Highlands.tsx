import { useId } from 'react'

/** Perspective originale, en deux plans de façade. Les groupes suivent la séquence de l’accueil. */
export function Highlands({ stage = 6 }: { stage?: number }) {
  const id = useId()
  const brick = 'url(#' + id + '-brick)'
  return (
    <svg
      className="highlands"
      viewBox="0 0 800 620"
      aria-hidden="true"
      data-stage={stage}
      strokeLinejoin="round"
    >
      <defs>
        <pattern id={id + '-brick'} patternUnits="userSpaceOnUse" width="34" height="14">
          <rect width="34" height="14" fill="#bf6242" />
          <path
            d="M0 0H34M0 7H34M0 0V7M17 7V14"
            fill="none"
            stroke="#f7be8e"
            strokeOpacity=".53"
            strokeWidth=".8"
          />
          <path d="M2 3H15M22 11H32" stroke="#923e25" strokeWidth="3" opacity=".22" />
        </pattern>
        <g id={id + '-tree'}>
          <path fill="#385a4f" d="M-1 0L-4-62L-28-100L-5-78L0-162L6-85L28-112L6-61L3 0Z" />
          {[
            [0, -157, 25, 50],
            [-15, -111, 26, 47],
            [18, -107, 23, 50],
            [1, -83, 36, 33],
          ].map(([x, y, rx, ry], i) => (
            <ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} fill={i % 2 ? '#486b57' : '#68866b'} />
          ))}
          <path d="M0-43L3-170M2-80L-18-120M1-99L22-134" stroke="#254b40" fill="none" strokeWidth="2" />
        </g>
        <g id={id + '-window'}>
          <rect x="-6" y="-5" width="62" height="96" fill="#f4d8ae" />
          <rect width="50" height="87" fill="#263f3e" />
          <path fill="#749089" d="M4 4H46V28L4 57Z" />
          <path d="M25 0V88M0 23H50M0 57H50" stroke="#cb9866" strokeWidth="3" />
          <path stroke="#643828" strokeWidth="5" d="M-9 93H59" />
        </g>
        <g id={id + '-bush'}>
          {[-69, -40, -18, 10, 34, 61].map((a) => (
            <path
              key={a}
              transform={'rotate(' + String(a) + ')'}
              d="M0 0Q-19-29 0-63Q15-32 0 0"
              fill={a > 0 ? '#285d4e' : '#48775d'}
              stroke="#224b3e"
              strokeWidth=".8"
            />
          ))}
        </g>
      </defs>
      <circle cx="584" cy="155" r="105" fill="#e7a16e" />
      <path fill="#d7d9c6" d="M0 290Q106 230 178 251L362 189L516 244Q575 234 704 171L800 198V468H0Z" />
      <path d="M0 334L110 285L228 294L499 322L700 239L800 248V474H0Z" fill="#a1b29a" />
      <path fill="#78917c" d="M0 360Q111 308 218 333L566 372Q695 278 800 286V484H0Z" />
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          d="M0 351Q149 283 306 360T800 296"
          transform={'translate(0 ' + String(i * 9) + ')'}
          stroke="#e6e2c5"
          opacity=".6"
          fill="none"
        />
      ))}
      <path fill="#c9c9a0" d="M0 415L800 377V541L470 604L0 534Z" />
      <path fill="#97a17e" d="M67 493L280 389L799 432L560 550L369 553Z" />
      <g opacity=".9">
        {[
          'translate(82 441) scale(.87)',
          'translate(132 427) scale(1.38)',
          'translate(670 415) scale(1.32)',
          'translate(724 445) scale(.85)',
        ].map((t) => (
          <use key={t} href={'#' + id + '-tree'} transform={t} />
        ))}
      </g>
      <g fill="none" stroke="currentColor" opacity=".55" strokeWidth="1">
        <path
          d="M61 469L489 565L744 456M122 495L330 382L725 448M181 502V87M542 561V54M74 189L672 273M38 455H774"
          strokeDasharray="6 6"
        />
        <path d="M96 522L487 610L682 527M128 512L106 543M503 579L473 620M668 508L691 539M150 110H501M150 104V116M501 104V116" />
        <circle cx="150" cy="110" r="4" />
        <circle cx="501" cy="110" r="4" />
      </g>
      <g className="plate-layer" opacity={stage >= 2 ? 1 : 0}>
        <path fill="#6c6556" d="M152 443L522 517L665 443V465L522 545L152 466Z" />
        <path fill="#ebd2aa" d="M152 443L309 377L665 443L522 520Z" />
        <path d="M152 443L522 520V545L152 466Z" fill="#c9b493" />
        <path
          fill="#ebdaba"
          stroke="#8d795e"
          d="M295 474L384 491L354 513L264 494ZM264 494V500L354 520V513ZM264 500L354 520L337 531L246 511ZM246 511V518L337 538V531Z"
        />
        <path fill="#eee2c8" d="M247 519L337 539L231 569L119 552Z" />
      </g>
      <g className="plate-layer" opacity={stage >= 3 ? 1 : 0}>
        <path fill="#873f2c" d="M528 514V239L592 115L665 211V444Z" />
        <g transform="matrix(1 .2 0 1 206 190)">
          <rect width="322" height="255" fill={brick} />
          <path fill="#682d22" opacity=".52" d="M0 0H322V38L0 19ZM0 126H322V170L0 147Z" />
          {[28, 134, 241].map((x) => (
            <g key={x}>
              <use href={'#' + id + '-window'} x={x} y="28" />
              <use href={'#' + id + '-window'} x={x} y="157" />
            </g>
          ))}
          <path fill="#3d3225" d="M132 151H192V255H132Z" />
          <path fill="#9f623a" d="M136 155H188V254H136Z" />
          <path d="M148 157V254M161 157V254M175 157V254" stroke="#613a29" />
          <circle fill="#f7d596" cx="180" cy="205" r="3" />
        </g>
        <g transform="matrix(1 -.51 0 1 528 260)">
          {[22, 88].map((x) => (
            <g key={x}>
              <use href={'#' + id + '-window'} transform={'translate(' + String(x) + ' 28) scale(.68 .92)'} />
              <use
                href={'#' + id + '-window'}
                transform={'translate(' + String(x) + ' 157) scale(.68 .92)'}
              />
            </g>
          ))}
          <rect x="54" y="-57" width="25" height="40" fill="#412e24" />
          <path stroke="#dea57c" d="M55-47H78M55-38H78M55-29H78" />
        </g>
      </g>
      <g className="plate-layer" opacity={stage >= 4 ? 1 : 0}>
        <path fill="#48514a" d="M130 191L248 39L599 95L501 261Z" />
        <path d="M126 193L248 39L599 95L693 224L683 229L598 111L503 271L126 202Z" fill="#462f27" />
        <path fill="#536159" d="M126 193L248 39L599 95L501 261Z" />
        {Array.from({ length: 39 }, (_, i) => (
          <line
            key={i}
            x1={248 + i * 9}
            y1={39 + (i * 56) / 39}
            x2={126 + (i * 375) / 39}
            y2={193 + (i * 68) / 39}
            stroke="#9fa695"
            opacity=".62"
            strokeWidth="1.5"
          />
        ))}
        <path d="M247 38L599 94L694 224" fill="none" stroke="#283d37" strokeWidth="7" />
        <path d="M127 194L501 262L599 95" fill="none" stroke="#e5b57e" strokeWidth="4" />
      </g>
      <g className="plate-layer" opacity={stage >= 5 ? 1 : 0}>
        <g transform="matrix(1 .2 0 1 158 203)">
          <path fill="#8d5335" d="M-12 114H358L392 94H38Z" />
          <path d="M-12 114H358V126H-12Z" fill="#493526" />
          <path d="M-12 114H358" stroke="#e6b780" strokeWidth="4" />
          {Array.from({ length: 37 }, (_, i) => (
            <path key={i} stroke="#edd2a3" strokeWidth="3" d={'M' + String(i * 9.5) + ' 75v38'} />
          ))}
          <path d="M-5 73H347M-5 109H347" stroke="#f4ddaf" strokeWidth="5" />
          {[0, 86, 172, 258, 344].map((x) => (
            <g key={x} transform={'translate(' + String(x) + ' 0)'}>
              <path d="M0 0V239M0 34L27 1M0 157L25 126" stroke="#573823" fill="none" strokeWidth="9" />
              <path d="M-2 0V239M-2 34L25 1M-2 157L23 126" stroke="#d8a76e" fill="none" strokeWidth="4" />
              <rect x="-8" y="219" width="16" height="21" fill="#efe1bd" />
            </g>
          ))}
        </g>
        <path fill="#332e24" d="M516 389L555 366V377L516 401Z" />
      </g>
      <g className="plate-layer" opacity={stage >= 6 ? 1 : 0}>
        {[
          'translate(95 479) scale(.82)',
          'translate(155 492)',
          'translate(208 493) scale(.65)',
          'translate(589 527) scale(.73)',
          'translate(632 503)',
          'translate(698 478) scale(1.24)',
          'translate(754 483) scale(.7)',
        ].map((t) => (
          <use key={t} href={'#' + id + '-bush'} transform={t} />
        ))}
      </g>
    </svg>
  )
}
