// Prints the build or start command the container should run, taken from the same place Railway reads it, so the
// Docker image and the Railway deploy can never drift apart.
//   node docker/railway-command.mjs build|start
// Order: DOCKER_BUILD_COMMAND / DOCKER_START_COMMAND env (set in docker/build.env when a repo needs it),
// then railway.toml / railway.json, then package.json scripts.
import { existsSync, readFileSync } from 'node:fs'

const phase = process.argv[2]
if (phase !== 'build' && phase !== 'start') {
  console.error('usage: node docker/railway-command.mjs build|start')
  process.exit(2)
}

const override = process.env[phase === 'build' ? 'DOCKER_BUILD_COMMAND' : 'DOCKER_START_COMMAND']
const key = phase === 'build' ? 'buildCommand' : 'startCommand'
const section = phase === 'build' ? 'build' : 'deploy'

function fromToml() {
  if (!existsSync('railway.toml')) return null
  let current = ''
  for (const raw of readFileSync('railway.toml', 'utf8').split('\n')) {
    const line = raw.replace(/\s+#.*$/, '').trim()
    const header = line.match(/^\[([^\]]+)\]$/)
    if (header) { current = header[1].trim(); continue }
    const kv = line.match(/^([A-Za-z]+)\s*=\s*(["'])(.*)\2$/)
    if (kv && current === section && kv[1] === key) return kv[3].replace(/\\"/g, '"')
  }
  return null
}

function fromJson() {
  if (!existsSync('railway.json')) return null
  try { return JSON.parse(readFileSync('railway.json', 'utf8'))?.[section]?.[key] || null } catch { return null }
}

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts || {}
const fallback = phase === 'build' ? (scripts.build && 'npm run build') : 'npm run migrate && npm start'

const command = (override && override.trim()) || fromToml() || fromJson() || fallback
if (!command) {
  console.error(`No ${phase} command found`)
  process.exit(1)
}
process.stdout.write(command)
