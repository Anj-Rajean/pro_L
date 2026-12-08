import { ChevronDown } from 'lucide-react'

import { FAQ } from '../data/content'
import { Section } from './ui'

export function FAQSection() {
  return (
    <Section id="questions" title="Vos questions, nos réponses." className="pt-0 lg:pt-0">
      <div className="divide-separator border-separator mt-10 max-w-4xl divide-y border-y">
        {FAQ.map(([question, answer]) => (
          <details key={question} className="faq group">
            <summary className="text-headline flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
              {question}
              <ChevronDown
                className="text-accent size-5 shrink-0 transition-transform duration-[220ms] group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="text-label-2 max-w-prose pb-6 text-[1.0625rem] leading-relaxed">{answer}</p>
          </details>
        ))}
      </div>
    </Section>
  )
}
