import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { App } from './App'

document.body.classList.add(window.desktop ? 'desktop' : 'browser-preview')
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
