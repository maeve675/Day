// Importing Electron ensures that its matching development runtime is available.
import electron from 'electron'
import { existsSync } from 'node:fs'
if (!existsSync(electron)) throw new Error('The Electron runtime could not be installed.')
