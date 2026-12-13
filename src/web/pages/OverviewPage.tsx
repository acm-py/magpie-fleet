import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Gauge,
  Server,
  Wallet
} from 'lucide-react'
import type { NodeInspection, TelemetrySummary, Vendor } from '../../shared/contracts.js'
import { formatCompact, formatMs, formatPercent, formatShortTime } from '../format.ts'
import { useI18n } from '../i18n.tsx'

type OverviewPageProps = {
  nodes: NodeInspection[]
  vendors: Vendor[]
  telemetry: TelemetrySummary | null
  loadingNodes: boolean
  loadingTelemetry: boolean
  onOpenNode: (index: number) => void
  onOpenUsage: () => void
  onOpenProviders: () => void
}

export function OverviewPage({
  nodes,
  vendors,
  telemetry,
  loadingNodes,
  loadingTelemetry,
  onOpenNode,
  onOpenUsage,
  onOpenProviders
}: OverviewPageProps) {
  const { t, locale } = useI18n()
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null)

  const onlineNodes = useMemo(() => nodes.filter((n) => n.reachable).length, [nodes])
  const totalEnabledModels = useMemo(
    () => vendors.reduce((sum, v) => sum + v.models.length, 0),
    [vendors]
  )

  const hourly = telemetry?.hourly ?? []
  const maxHourly = useMemo(
    () => Math.max(1, ...hourly.map((h) => h.requests)),
    [hourly]
  )

  const maxLatency = useMemo(
    () => Math.max(50, ...nodes.map((n) => n.latency ?? 0)),
    [nodes]
  )

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpi.nodes')}</span>
            <Server className="w-4 h-4" />
          </div>
          {loadingNodes && nodes.length === 0 ? (
            <div className="skeleton h-8 w-24 mt-2.5" />
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-[24px] font-semibold font-mono-num tracking-tight">
                {onlineNodes}
              </span>
              <span className="text-[13px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                / {nodes.length}
              </span>
            </div>
          )}
          <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {nodes.reduce((acc, n) => acc + n.agents.filter((a) => a.configured).length, 0)}{' '}
            {locale === 'zh' ? '个已接入 CLI 智能体' : 'configured CLI agents'}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenProviders}
          className="surface-card p-4 text-left cursor-pointer hover:opacity-95 transition-opacity"
        >
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpi.providers')}</span>
            <Cpu className="w-4 h-4" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[24px] font-semibold font-mono-num tracking-tight">
              {vendors.length}
            </span>
            <span className="text-[13px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
              · {totalEnabledModels} {locale === 'zh' ? '个启用模型' : 'models'}
            </span>
          </div>
          <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {locale === 'zh' ? '中心网关统一托管上游密钥' : 'Managed centrally on hub gateway'}
          </div>
        </button>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpi.requests')}</span>
            <Activity className="w-4 h-4" />
          </div>
          {loadingTelemetry && !telemetry ? (
            <div className="skeleton h-8 w-28 mt-2.5" />
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-[24px] font-semibold font-mono-num tracking-tight">
                {formatCompact(telemetry?.totalRequests ?? 0)}
              </span>
              <span
                className="text-[12.5px] font-mono-num font-medium"
                style={{
                  color:
                    (telemetry?.successRate ?? 100) >= 98
                      ? 'var(--success)'
                      : 'var(--warning)'
                }}
              >
                {formatPercent(telemetry?.successRate ?? 100)}
              </span>
            </div>
          )}
          <div className="mt-1.5 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            {formatCompact((telemetry?.totalInTokens ?? 0) + (telemetry?.totalOutTokens ?? 0))}{' '}
            tokens · {telemetry?.errorCount ?? 0} err
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpi.latency')}</span>
            <Gauge className="w-4 h-4" />
          </div>
          {loadingTelemetry && !telemetry ? (
            <div className="skeleton h-8 w-28 mt-2.5" />
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-[24px] font-semibold font-mono-num tracking-tight">
                {formatMs(telemetry?.ttftP50 ?? 0)}
              </span>
              <span className="text-[12.5px] font-mono-num" style={{ color: 'var(--accent)' }}>
                {formatPercent(telemetry?.cacheHitRate ?? 0)} cache
              </span>
            </div>
          )}
          <div className="mt-1.5 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            P95 {formatMs(telemetry?.ttftP95 ?? 0)} · {formatCompact(telemetry?.totalCacheRead ?? 0)}{' '}
            cached
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 surface-card p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-[14px] font-semibold m-0">{t('overview.chart.title')}</h2>
            <div className="flex items-center gap-3 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--accent)' }} />
                {t('overview.chart.requests')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--danger)' }} />
                {t('overview.chart.errors')}
              </span>
            </div>
          </div>

          {hourly.length === 0 ? (
            <div className="flex-1 min-h-[170px] flex items-center justify-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {loadingTelemetry ? t('common.loading') : t('common.empty')}
            </div>
          ) : (
            <div className="relative">
              <div className="h-[172px] flex items-end gap-1.5 pt-4 pb-1 px-1">
                {hourly.map((bucket, idx) => {
                  const totalHeight = Math.max(4, Math.round((bucket.requests / maxHourly) * 100))
                  const errHeight =
                    bucket.errors > 0
                      ? Math.max(4, Math.round((bucket.errors / maxHourly) * 100))
                      : 0
                  const isHovered = hoveredBucket === idx
                  return (
                    <div
                      key={bucket.hour}
                      onMouseEnter={() => setHoveredBucket(idx)}
                      onMouseLeave={() => setHoveredBucket(null)}
                      className="flex-1 h-full flex flex-col justify-end items-center gap-0.5 cursor-pointer group"
                    >
                      <div className="w-full flex flex-col justify-end items-center h-full">
                        {errHeight > 0 && (
                          <div
                            className="w-full max-w-[20px] rounded-t-sm transition-opacity"
                            style={{
                              height: `${Math.min(100, errHeight)}%`,
                              backgroundColor: 'var(--danger)',
                              opacity: isHovered ? 1 : 0.85
                            }}
                          />
                        )}
                        <div
                          className={`w-full max-w-[20px] transition-opacity ${errHeight > 0 ? 'rounded-b-sm' : 'rounded-sm'}`}
                          style={{
                            height: `${Math.max(3, totalHeight - errHeight)}%`,
                            backgroundColor:
                              bucket.requests > 0 ? 'var(--accent)' : 'var(--border)',
                            opacity: bucket.requests > 0 ? (isHovered ? 1 : 0.78) : 0.45
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
              <div
                className="flex items-center justify-between text-[11px] font-mono-num pt-1.5 border-t"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                <span>{hourly[0]?.hour.slice(5)}</span>
                {hoveredBucket !== null && hourly[hoveredBucket] ? (
                  <span style={{ color: 'var(--text-primary)' }}>
                    {hourly[hoveredBucket].hour} · {hourly[hoveredBucket].requests} req ·{' '}
                    {hourly[hoveredBucket].errors} err ·{' '}
                    {formatCompact(hourly[hoveredBucket].tokens)} tok
                  </span>
                ) : (
                  <span>{hourly[Math.floor(hourly.length / 2)]?.hour.slice(5)}</span>
                )}
                <span>{hourly[hourly.length - 1]?.hour.slice(5)}</span>
              </div>
            </div>
          )}
        </section>

        <section className="surface-card p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold m-0 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {t('overview.quotas.title')}
            </h2>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[210px]">
            {!telemetry || telemetry.quotas.length === 0 ? (
              <div className="h-full min-h-[140px] flex items-center justify-center text-[12.5px] text-center px-4" style={{ color: 'var(--text-muted)' }}>
                {t('overview.quotas.empty')}
              </div>
            ) : (
              telemetry.quotas.map((q) => (
                <div key={`${q.provider}-${q.name}`} className="subtle-card p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium truncate">{q.name || q.provider}</span>
                    {q.balance && (
                      <span className="font-mono-num text-[12px] font-semibold" style={{ color: 'var(--success)' }}>
                        {q.balance === '$-1.00'
                          ? locale === 'zh'
                            ? '不限额'
                            : 'Unlimited'
                          : q.balance}
                      </span>
                    )}
                  </div>
                  {q.windows.map((w, i) => (
                    <div key={i} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        <span>{w.name || 'window'}</span>
                        <span>{w.pct !== undefined ? `${Math.round(w.pct)}%` : `${w.used ?? 0}/${w.limit ?? '-'}`}</span>
                      </div>
                      {w.pct !== undefined && (
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, w.pct))}%`,
                              backgroundColor: w.pct > 85 ? 'var(--danger)' : 'var(--accent)'
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 surface-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold m-0">{t('overview.nodes.title')}</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenNode(0)}
            >
              <span>{t('overview.nodes.manage')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {nodes.map((node) => {
              const driftAgents = node.agents.filter((a) => a.drift)
              const latPct = node.latency ? Math.min(100, Math.round((node.latency / maxLatency) * 100)) : 0
              return (
                <button
                  key={node.index}
                  type="button"
                  onClick={() => onOpenNode(node.index)}
                  className="subtle-card p-3.5 text-left cursor-pointer hover:border-[var(--accent)] transition-colors space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: node.reachable ? 'var(--success)' : 'var(--danger)' }}
                        />
                        <span className="text-[13.5px] font-semibold truncate">{node.name}</span>
                        {node.hub && <span className="badge badge-accent">{t('common.hub')}</span>}
                      </div>
                      <div className="text-[11.5px] font-mono-num mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                        {node.region} · {node.address}
                      </div>
                    </div>
                    <span className="text-[12px] font-mono-num shrink-0" style={{ color: 'var(--text-secondary)' }}>
                      {formatMs(node.latency)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {node.agents.map((agent) => (
                      <span
                        key={agent.agent}
                        className={`badge ${
                          !agent.installed
                            ? 'badge-neutral'
                            : agent.drift
                              ? 'badge-warning'
                              : agent.configured
                                ? 'badge-success'
                                : 'badge-neutral'
                        }`}
                      >
                        {agent.label}
                        {agent.installed && !agent.configured && ' · ' + (locale === 'zh' ? '未接' : 'off')}
                        {agent.drift && ' !'}
                      </span>
                    ))}
                    {node.extraClis
                      .filter((c) => c.installed)
                      .map((c) => (
                        <span key={c.id} className="badge badge-neutral">
                          {c.id}
                        </span>
                      ))}
                  </div>

                  <div className="space-y-1">
                    <div className="h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${latPct}%`,
                          backgroundColor:
                            (node.latency ?? 0) > 1200 ? 'var(--warning)' : 'var(--accent)'
                        }}
                      />
                    </div>
                    {driftAgents.length > 0 && (
                      <div className="text-[11px]" style={{ color: 'var(--warning)' }}>
                        {driftAgents.length} {locale === 'zh' ? '个 CLI 存在配置漂移' : 'CLI(s) with drift'}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        <section className="surface-card p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold m-0 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" style={{ color: 'var(--warning)' }} />
              {t('overview.errors.title')}
            </h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenUsage}>
              {t('overview.errors.viewAll')}
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto max-h-[260px]">
            {!telemetry || telemetry.recentErrors.length === 0 ? (
              <div className="h-full min-h-[150px] flex flex-col items-center justify-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                <CheckCircle2 className="w-5 h-5" style={{ color: 'var(--success)' }} />
                <span>{t('overview.errors.empty')}</span>
              </div>
            ) : (
              telemetry.recentErrors.slice(0, 8).map((err, idx) => (
                <div key={`${err.t}-${idx}`} className="subtle-card p-2.5 text-[12px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="badge badge-danger font-mono-num">HTTP {err.status}</span>
                    <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatShortTime(err.t)}
                    </span>
                  </div>
                  <div className="font-mono-num truncate font-medium">
                    {err.provider}/{err.model}
                  </div>
                  <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      {err.callerKeyName || '-'} · {err.agent || '-'}
                    </span>
                    <span className="font-mono-num">{formatMs(err.ms)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
