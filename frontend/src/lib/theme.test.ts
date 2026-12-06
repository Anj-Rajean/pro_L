import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { applyTheme, setThemePreference, useThemePreference } from './theme'

afterEach(() => setThemePreference('system'))

describe('apparence', () => {
  it('applique et mémorise le thème choisi', () => {
    const { result } = renderHook(() => useThemePreference())
    expect(result.current).toBe('system')
    act(() => setThemePreference('dark'))
    expect(result.current).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('iolty.apparence')).toBe('dark')
  })

  it('« Système » retire le thème forcé', () => {
    setThemePreference('light')
    setThemePreference('system')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(window.localStorage.getItem('iolty.apparence')).toBeNull()
  })

  it('relit la préférence au démarrage', () => {
    window.localStorage.setItem('iolty.apparence', 'light')
    applyTheme()
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
