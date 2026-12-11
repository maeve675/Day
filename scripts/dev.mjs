import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import electron from 'electron'

const server = await createServer()
await server.listen()
const env = { ...process.env, DAY_DEV_URL: 'http://127.0.0.1:5173' }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.', ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true })
const stop = async () => { child.kill(); await server.close() }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.on('exit', async (code) => { await server.close(); process.exit(code ?? 0) })
