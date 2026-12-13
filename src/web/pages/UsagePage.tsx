import { useMemo, useState } from 'react'
import { Activity, AlertCircle, Gauge, Layers, Search } from 'lucide-react'
import type { TelemetrySummary } from '../../shared/contracts.js'
import { formatCompact, formatMs, formatPercent, formatShortTime } from '../format.ts'
import { useI18n } from '../i18n.tsx'

type UsagePageProps = {
  telemetry: TelemetrySummary | null
  windowHours: 24 | 72 | 168
  loading: boolean
  onChangeWindow: (hours: 24 | 72 | 168) => void
}

export function UsagePage({
  telemetry,
  windowHours,
  loading,
  onChangeWindow
}: UsagePageProps) {
  const { t } = useI18n()
  const [nodeFilter, setNodeFilter] = useState('')
  const [agentFilter, setAgentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'err'>('all')
  const [search, setSearch] = useState('')

  const callerOptions = useMemo(
    () => Array.from(new Set((telemetry?.recentLogs ?? []).map((r) => r.callerKeyName).filter(Boolean))),
    [telemetry]
  )

  const agentOptions = useMemo(
    () => Array.from(new Set((telemetry?.recentLogs ?? []).map((r) => r.agent).filter(Boolean))),
    [telemetry]
  )

  const filteredLogs = useMemo(() => {
    const logs = telemetry?.recentLogs ?? []
    const q = search.trim().toLowerCase()
    return logs.filter((item) => {
      if (nodeFilter && item.callerKeyName !== nodeFilter) return false
      if (agentFilter && item.agent !== agentFilter) return false
      if (statusFilter === 'ok' && (item.status < 200 || item.status >= 400)) return false
      if (statusFilter === 'err' && item.status < 400) return false
      if (q) {
        const haystack = `${item.provider}/${item.model} ${item.callerKeyName} ${item.agent} ${item.status}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [telemetry, nodeFilter, agentFilter, statusFilter, search])

  const maxModelTokens = useMemo(
    () => Math.max(1, ...(telemetry?.byModel ?? []).map((m) => m.tokens)),
    [telemetry]
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex p-1 rounded-xl border"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
        >
          {([24, 72, 168] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => onChangeWindow(h)}
              className="px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: windowHours === h ? 'var(--bg-surface)' : 'transparent',
                color: windowHours === h ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: windowHours === h ? 'var(--shadow-sm)' : 'none'
              }}
            >
              {h === 24 ? t('usage.window.24') : h === 72 ? t('usage.window.72') : t('usage.window.168')}
            </button>
          ))}
        </div>

        {loading && (
          <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {t('common.loading')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.chart.requests')}</span>
            <Activity className="w-4 h-4" />
          </div>
          <div className="mt-2 text-[22px] font-semibold font-mono-num">
            {formatCompact(telemetry?.totalRequests ?? 0)}
          </div>
          <div
            className="mt-1 text-[11.5px] font-mono-num"
            style={{
              color: (telemetry?.successRate ?? 100) >= 98 ? 'var(--success)' : 'var(--warning)'
            }}
          >
            {formatPercent(telemetry?.successRate ?? 100)} OK
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.chart.errors')}</span>
            <AlertCircle className="w-4 h-4" />
          </div>
          <div
            className="mt-2 text-[22px] font-semibold font-mono-num"
            style={{ color: (telemetry?.errorCount ?? 0) > 0 ? 'var(--danger)' : 'var(--text-primary)' }}
          >
            {telemetry?.errorCount ?? 0}
          </div>
          <div className="mt-1 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            HTTP 4xx / 5xx
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>Tokens</span>
            <Layers className="w-4 h-4" />
          </div>
          <div className="mt-2 text-[22px] font-semibold font-mono-num">
            {formatCompact((telemetry?.totalInTokens ?? 0) + (telemetry?.totalOutTokens ?? 0))}
          </div>
          <div className="mt-1 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            In {formatCompact(telemetry?.totalInTokens ?? 0)} · Out{' '}
            {formatCompact(telemetry?.totalOutTokens ?? 0)}
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>TTFT & Cache</span>
            <Gauge className="w-4 h-4" />
          </div>
          <div className="mt-2 text-[22px] font-semibold font-mono-num">
            {formatMs(telemetry?.ttftP50 ?? 0)}
          </div>
          <div className="mt-1 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            P95 {formatMs(telemetry?.ttftP95 ?? 0)} · Cache {formatPercent(telemetry?.cacheHitRate ?? 0)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="surface-card p-4 space-y-3">
          <h2 className="text-[14px] font-semibold m-0">{t('usage.byNode')}</h2>
          <div className="space-y-2">
            {!telemetry || telemetry.byNode.length === 0 ? (
              <div className="py-6 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                {t('common.empty')}
              </div>
            ) : (
              telemetry.byNode.map((item) => (
                <div key={item.name} className="subtle-card p-3 space-y-1">
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="font-mono-num font-medium truncate">{item.name}</span>
                    <span className="font-mono-num">
                      {item.requests} req{item.errors > 0 ? ` (${item.errors} err)` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      {formatCompact(item.inTokens + item.outTokens)} tok · cache{' '}
                      {formatPercent(item.cacheHitRate)}
                    </span>
                    <span>P50 {formatMs(item.ttftP50)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="surface-card p-4 space-y-3">
          <h2 className="text-[14px] font-semibold m-0">{t('usage.byAgent')}</h2>
          <div className="space-y-2">
            {!telemetry || telemetry.byAgent.length === 0 ? (
              <div className="py-6 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                {t('common.empty')}
              </div>
            ) : (
              telemetry.byAgent.map((item) => (
                <div key={item.agent} className="subtle-card p-3 flex items-center justify-between gap-2 text-[12.5px]">
                  <div>
                    <div className="font-mono-num font-medium">{item.agent}</div>
                    <div className="text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {formatCompact(item.tokens)} tokens
                    </div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div>{item.requests} req</div>
                    {item.errors > 0 && (
                      <div className="text-[11px]" style={{ color: 'var(--danger)' }}>
                        {item.errors} err
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="surface-card p-4 space-y-3">
          <h2 className="text-[14px] font-semibold m-0">{t('usage.byModel')}</h2>
          <div className="space-y-2.5">
            {!telemetry || telemetry.byModel.length === 0 ? (
              <div className="py-6 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                {t('common.empty')}
              </div>
            ) : (
              telemetry.byModel.slice(0, 10).map((item) => (
                <div key={item.model} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[12px] font-mono-num">
                    <span className="truncate font-medium">{item.model}</span>
                    <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {item.requests} req · {formatMs(item.ttftP50)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(4, Math.round((item.tokens / maxModelTokens) * 100))}%`,
                        backgroundColor: 'var(--accent)'
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="surface-card overflow-hidden">
        <div
          className="px-4 py-3.5 border-b flex flex-wrap items-center justify-between gap-2.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 className="text-[14px] font-semibold m-0">{t('usage.logs')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                className="field-input pl-8 py-1 text-[12px] w-44"
                placeholder={t('common.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="field-input w-auto py-1 text-[12px]"
              value={nodeFilter}
              onChange={(e) => setNodeFilter(e.target.value)}
            >
              <option value="">{t('usage.filter.node')}</option>
              {callerOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              className="field-input w-auto py-1 text-[12px]"
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
            >
              <option value="">{t('usage.filter.agent')}</option>
              {agentOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              className="field-input w-auto py-1 text-[12px]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'ok' | 'err')}
            >
              <option value="all">{t('usage.filter.status')}</option>
              <option value="ok">{t('usage.filter.ok')}</option>
              <option value="err">{t('usage.filter.err')}</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-subtle)' }}>
                <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.time')}
                </th>
                <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.caller')}
                </th>
                <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.agent')}
                </th>
                <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.model')}
                </th>
                <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.status')}
                </th>
                <th className="py-2.5 px-3 font-medium text-right" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.ttft')}
                </th>
                <th className="py-2.5 px-3 font-medium text-right" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.total')}
                </th>
                <th className="py-2.5 px-3 font-medium text-right" style={{ color: 'var(--text-muted)' }}>
                  {t('usage.col.tokens')}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                    {t('common.empty')}
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 120).map((row, idx) => (
                  <tr key={`${row.t}-${idx}`} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                    <td className="py-2 px-3 font-mono-num whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                      {formatShortTime(row.t)}
                    </td>
                    <td className="py-2 px-3 font-mono-num">{row.callerKeyName || '-'}</td>
                    <td className="py-2 px-3 font-mono-num">{row.agent || '-'}</td>
                    <td className="py-2 px-3 font-mono-num max-w-[240px] truncate">
                      {row.provider}/{row.model}
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`badge font-mono-num ${
                          row.status >= 400 ? 'badge-danger' : 'badge-success'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono-num text-right">{formatMs(row.ttftMs)}</td>
                    <td className="py-2 px-3 font-mono-num text-right">{formatMs(row.ms)}</td>
                    <td className="py-2 px-3 font-mono-num text-right whitespace-nowrap">
                      {formatCompact(row.inTokens)} / {formatCompact(row.outTokens)} /{' '}
                      {formatCompact(row.cacheRead)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
