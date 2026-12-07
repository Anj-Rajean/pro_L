import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/inter'
import '@fontsource-variable/orbitron'
import '@fontsource-variable/bricolage-grotesque'
import '@/styles/index.css'

import { applyTheme } from '@/lib/theme'

import { App } from './App'

applyTheme()

const root = document.getElementById('root')
if (!root) throw new Error('Élément #root introuvable.')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
