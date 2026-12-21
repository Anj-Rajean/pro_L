import type { TabItem } from './TabNav'

/** Onglets portés par un paramètre de l'adresse ; le premier est l'onglet par défaut. */
export function paramTabs<K extends string>(
  params: URLSearchParams,
  name: string,
  tabs: readonly { key: K; label: string; count?: number; icon?: TabItem['icon'] }[],
): { active: K; items: TabItem[] } {
  const first = tabs[0]
  if (!first) throw new Error('Aucun onglet.')
  const active = tabs.find((t) => t.key === params.get(name)) ?? first
  return {
    active: active.key,
    items: tabs.map((tab) => {
      const next = new URLSearchParams(params)
      if (tab === first) next.delete(name)
      else next.set(name, tab.key)
      return {
        to: `?${next.toString()}`,
        label: tab.label,
        count: tab.count,
        icon: tab.icon,
        active: tab === active,
      }
    }),
  }
}
