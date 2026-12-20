import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './styles/global.css'
import './styles/interface-polish.css'
import './styles/theme-preference.css'
import '../../shared/vorqix-tokens.css'

const root=document.getElementById('root')
if(!root) throw new Error('Elemento #root não encontrado.')
createRoot(root).render(<StrictMode><App /></StrictMode>)
