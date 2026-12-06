import { Monitor, Moon, Sun } from 'lucide-react'

import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'
import { setThemePreference, useThemePreference, type ThemePreference } from '@/lib/theme'

const OPTIONS: { value: ThemePreference; label: string; description: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Clair', description: 'Fond clair en permanence.', icon: Sun },
  { value: 'dark', label: 'Sombre', description: 'Fond sombre en permanence.', icon: Moon },
  { value: 'system', label: 'Système', description: 'Suit le réglage de votre appareil.', icon: Monitor },
]

export function AppearancePage() {
  const preference = useThemePreference()
  const { notify } = useToast()
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Apparence" description="Choisissez le thème de l’interface sur cet appareil." />
      <SettingsSection footer="Ce choix est enregistré dans ce navigateur uniquement.">
        <fieldset>
          <legend className="sr-only">Thème</legend>
          {OPTIONS.map(({ value, label, description, icon: Icon }) => (
            <label
              key={value}
              className={cn(
                'border-separator flex cursor-pointer items-center gap-3 border-b px-4 py-3.5 last:border-0 sm:px-5',
                'has-[:focus-visible]:bg-fill/60',
              )}
            >
              <Icon className="text-label-2 size-5" aria-hidden="true" />
              <span className="flex-1">
                <span className="text-body block">{label}</span>
                <span
                  id={`theme-${value}-desc`}
                  className="text-footnote text-label-2 block"
                  aria-hidden="true"
                >
                  {description}
                </span>
              </span>
              <input
                type="radio"
                name="theme"
                value={value}
                aria-label={label}
                aria-describedby={`theme-${value}-desc`}
                checked={preference === value}
                onChange={() => {
                  setThemePreference(value)
                  notify(`Apparence : ${label.toLowerCase()}.`, 'success')
                }}
                className="size-4.5 accent-[var(--c-accent)]"
              />
            </label>
          ))}
        </fieldset>
      </SettingsSection>
    </div>
  )
}
