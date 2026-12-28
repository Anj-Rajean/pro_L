import { Plus } from 'lucide-react'

import { FAQ } from '../data/content'
import { Section } from './ui'

export function FAQSection() {
  return (
    <Section id="questions" title="Questions fréquentes" aside>
      <div className="divide-separator border-separator divide-y border-y">
        {FAQ.map(([question, answer]) => (
          <details key={question} className="faq group">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[1.0625rem] font-semibold [&::-webkit-details-marker]:hidden">
              {question}
              <Plus
                className="text-label-2 size-5 shrink-0 transition-transform duration-[220ms] group-open:rotate-45"
                strokeWidth={1.5}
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
