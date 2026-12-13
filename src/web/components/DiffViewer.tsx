import { useMemo } from 'react'
import type { ConfigFileDiff } from '../../shared/contracts.js'

type DiffLine = {
  kind: 'same' | 'add' | 'del'
  text: string
}

function computeLines(before: string, after: string): DiffLine[] {
  const a = before ? before.split('\n') : []
  const b = after ? after.split('\n') : []
  const m = a.length
  const n = b.length

  if (m * n > 250_000) {
    return [
      ...a.map((text): DiffLine => ({ kind: 'del', text })),
      ...b.map((text): DiffLine => ({ kind: 'add', text }))
    ]
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
      }
    }
  }

  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'del', text: a[i] })
      i++
    } else {
      out.push({ kind: 'add', text: b[j] })
      j++
    }
  }
  while (i < m) out.push({ kind: 'del', text: a[i++] })
  while (j < n) out.push({ kind: 'add', text: b[j++] })
  return out
}

export function DiffViewer({ file }: { file: ConfigFileDiff }) {
  const lines = useMemo(() => computeLines(file.before, file.after), [file.before, file.after])

  return (
    <div className="rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
      <div
        className="flex items-center justify-between px-3.5 py-2 text-[12px] border-b"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
      >
        <span className="font-mono-num font-medium">{file.path}</span>
        <span className={`badge ${file.changed ? 'badge-warning' : 'badge-success'}`}>
          {file.exists ? (file.changed ? 'Modified' : 'Unchanged') : 'New file'}
        </span>
      </div>
      <div
        className="overflow-x-auto max-h-[340px] overflow-y-auto py-2 font-mono-num text-[12px] leading-[1.55]"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        {lines.map((line, idx) => {
          const bg =
            line.kind === 'add'
              ? 'var(--success-soft)'
              : line.kind === 'del'
                ? 'var(--danger-soft)'
                : 'transparent'
          const color =
            line.kind === 'add'
              ? 'var(--success)'
              : line.kind === 'del'
                ? 'var(--danger)'
                : 'var(--text-secondary)'
          const prefix = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '
          return (
            <div
              key={idx}
              className="px-3 whitespace-pre flex"
              style={{ backgroundColor: bg, color }}
            >
              <span className="select-none w-5 shrink-0 opacity-75">{prefix}</span>
              <span>{line.text || ' '}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
