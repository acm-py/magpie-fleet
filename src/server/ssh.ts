import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import type { NodeConfig } from '../shared/contracts.js'
import { getHub, getMagpieCmd } from './config.js'

const execute = promisify(execFile)

export type SshTarget = Pick<NodeConfig, 'host' | 'alias'>

export function sshOptions(target: SshTarget, allowStdin = false): string[] {
  const args = allowStdin ? [] : ['-n']
  args.push('-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=8')
  if (target.alias) args.push('-oHostKeyAlias=' + target.alias)
  return args
}

export async function remote(
  target: SshTarget,
  command: string,
  options?: { timeoutMs?: number; maxBuffer?: number }
): Promise<string> {
  const args = [...sshOptions(target, false), target.host, command]
  const result = await execute('ssh', args, {
    timeout: options?.timeoutMs ?? 30000,
    maxBuffer: options?.maxBuffer ?? 8 * 1024 * 1024
  })
  return result.stdout.trim()
}

export async function remoteWithOutput(
  target: SshTarget,
  command: string,
  options?: { timeoutMs?: number; stdin?: string }
): Promise<{ code: number; stdout: string; stderr: string }> {
  const hasStdin = options?.stdin !== undefined
  const args = [...sshOptions(target, hasStdin), target.host, command]
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', args, {
      windowsHide: true,
      stdio: [hasStdin ? 'pipe' : 'ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('SSH command timed out'))
    }, options?.timeoutMs ?? 45000)

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += String(chunk)
    })
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 1024 * 1024) stderr += String(chunk)
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() })
    })
    if (hasStdin && child.stdin) {
      child.stdin.on('error', () => undefined)
      child.stdin.end(options.stdin)
    }
  })
}

export async function remotePython<T = unknown>(
  target: SshTarget,
  script: string,
  options?: {
    stdinJson?: unknown
    user?: string
    env?: Record<string, string>
    timeoutMs?: number
  }
): Promise<T> {
  const encoded = Buffer.from(script, 'utf8').toString('base64')
  const envPrefix = options?.env
    ? Object.entries(options.env)
        .map(([key, value]) => `${key}=${value}`)
        .join(' ') + ' '
    : ''
  const runner = options?.user ? `sudo -n -Hu ${options.user} ${envPrefix}python3` : `${envPrefix}python3`
  const command = `${runner} -c "import base64;exec(base64.b64decode('${encoded}'))"`
  const result = await remoteWithOutput(target, command, {
    timeoutMs: options?.timeoutMs ?? 40000,
    stdin: options?.stdinJson !== undefined ? JSON.stringify(options.stdinJson) : ''
  })
  if (result.code !== 0) {
    throw new Error(result.stderr || result.stdout || `Remote Python failed (${result.code})`)
  }
  return JSON.parse(result.stdout) as T
}

let management: Promise<string> | undefined
let disconnectFn: (() => void) | undefined

export function isManagementOpen(): boolean {
  return Boolean(management)
}

export function disconnectManagement(): void {
  disconnectFn?.()
}

export function openManagement(): Promise<string> {
  if (management) return management
  const hub = getHub()
  const magpie = getMagpieCmd()
  const address = '127.0.0.1:3746'
  const tunnel = spawn(
    'ssh',
    [
      ...sshOptions(hub, false),
      '-tt',
      '-oExitOnForwardFailure=yes',
      '-L',
      `${address}:${address}`,
      hub.host,
      `exec timeout 1h env ${magpie} web --gateway --no-open --addr ${address}`
    ],
    { windowsHide: true }
  )
  management = new Promise<string>((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => tunnel.kill(), 20000)
    disconnectFn = () => {
      tunnel.kill()
    }
    function finish() {
      clearTimeout(timer)
      management = undefined
      disconnectFn = undefined
      reject(new Error('Magpie Web unavailable'))
    }
    tunnel.once('error', finish)
    tunnel.once('exit', finish)
    tunnel.stderr.resume()
    tunnel.stdout.on('data', (chunk) => {
      output = (output + String(chunk)).slice(-4096)
      const match = output.match(/web on http:\/\/127\.0\.0\.1:3746\/\?k=([\w.~%-]+)\s/)
      if (match) {
        clearTimeout(timer)
        resolve(`http://${address}/?k=${match[1]}`)
        tunnel.stdout.removeAllListeners('data')
        tunnel.stdout.resume()
      }
    })
  })
  return management
}

process.on('exit', () => disconnectManagement())
