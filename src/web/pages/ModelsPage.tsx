import React, { useMemo, useState } from 'react'
import { Check, Layers, Plus, Send, Trash2 } from 'lucide-react'
import type {
  AgentKind,
  NodeInspection,
  RoutingGroup,
  RoutingStrategy,
  Vendor
} from '../../shared/contracts.js'
import { api } from '../api.ts'
import { ConfirmDialog, Modal } from '../components/Modal.tsx'
import { useToast } from '../components/Toast.tsx'
import { useI18n } from '../i18n.tsx'

type ModelsPageProps = {
  vendors: Vendor[]
  nodes: NodeInspection[]
  groups: RoutingGroup[]
  routes: RoutingStrategy[]
  onGroupsUpdated: (groups: RoutingGroup[]) => void
  onNodeUpdated: (node: NodeInspection) => void
}

export function ModelsPage({
  vendors,
  nodes,
  groups,
  routes,
  onGroupsUpdated,
  onNodeUpdated
}: ModelsPageProps) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [batchAgent, setBatchAgent] = useState<AgentKind>('codex')
  const [batchModel, setBatchModel] = useState('')
  const [batchBusy, setBatchBusy] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupRouting, setGroupRouting] = useState<string>('smart')
  const [groupNote, setGroupNote] = useState('')
  const [groupModels, setGroupModels] = useState<string[]>([])
  const [savingGroup, setSavingGroup] = useState(false)

  const [deleteGroupId, setDeleteGroupId] = useState<string | null>(null)
  const [deletingGroup, setDeletingGroup] = useState(false)

  const allHubModels = useMemo(() => {
    const list: Array<{ slug: string; providerId: string; providerName: string; model: string }> = []
    for (const vendor of vendors) {
      for (const model of vendor.models) {
        list.push({
          slug: `${vendor.id}/${model}`,
          providerId: vendor.id,
          providerName: vendor.name,
          model
        })
      }
    }
    return list
  }, [vendors])

  const effectiveBatchModel = batchModel || allHubModels[0]?.slug || ''

  const handleBatchSwitch = async () => {
    if (!effectiveBatchModel) return
    const targets = nodes.filter((n) =>
      n.agents.some((a) => a.agent === batchAgent && a.installed && a.configured)
    )
    if (targets.length === 0) {
      toast.info(locale === 'zh' ? '没有已接入该 CLI 的在线节点' : 'No configured nodes for this CLI')
      return
    }
    setBatchBusy(true)
    let ok = 0
    let failed = 0
    for (const node of targets) {
      try {
        const res = await api.setAgentModel(node.index, batchAgent, effectiveBatchModel)
        onNodeUpdated(res.node)
        ok++
      } catch {
        failed++
      }
    }
    setBatchBusy(false)
    if (failed === 0) {
      toast.success(
        locale === 'zh'
          ? `已为 ${ok} 台节点的 ${batchAgent} 切换默认模型`
          : `Updated ${batchAgent} default model on ${ok} node(s)`
      )
    } else {
      toast.error(`${ok} ok, ${failed} failed`)
    }
  }

  const handleCreateGroup = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!groupName.trim() || groupModels.length === 0) return
    setSavingGroup(true)
    try {
      const res = await api.saveGroup({
        name: groupName.trim(),
        routing: groupRouting,
        models: groupModels,
        note: groupNote.trim() || undefined
      })
      onGroupsUpdated(res.groups)
      setGroupName('')
      setGroupNote('')
      setGroupModels([])
      setCreateOpen(false)
      toast.success(locale === 'zh' ? '路由组已保存' : 'Routing group saved')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save group')
    } finally {
      setSavingGroup(false)
    }
  }

  const handleDeleteGroup = async () => {
    if (!deleteGroupId) return
    setDeletingGroup(true)
    try {
      const res = await api.deleteGroup(deleteGroupId)
      onGroupsUpdated(res.groups)
      setDeleteGroupId(null)
      toast.success(locale === 'zh' ? '路由组已删除' : 'Routing group deleted')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete group')
    } finally {
      setDeletingGroup(false)
    }
  }

  return (
    <div className="space-y-5">
      <section className="surface-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold m-0">{t('models.batch.title')}</h2>
            <p className="text-[12px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
              {locale === 'zh'
                ? '将统一模型 slug 推送到所有已接入所选 CLI 的节点。'
                : 'Push a single default model slug across all nodes configured for the chosen CLI.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="field-input w-auto py-1.5 text-[12.5px]"
              value={batchAgent}
              onChange={(e) => setBatchAgent(e.target.value as AgentKind)}
            >
              <option value="codex">Codex CLI</option>
              <option value="claude">Claude Code</option>
              <option value="opencode">OpenCode</option>
            </select>
            <select
              className="field-input w-auto min-w-[220px] py-1.5 text-[12.5px] font-mono-num"
              value={effectiveBatchModel}
              onChange={(e) => setBatchModel(e.target.value)}
            >
              {allHubModels.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.slug}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleBatchSwitch}
              disabled={batchBusy || !effectiveBatchModel}
              className="btn btn-primary btn-sm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{batchBusy ? t('common.saving') : t('models.batch.apply')}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="surface-card overflow-hidden">
        <div className="px-4 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <h2 className="text-[14px] font-semibold m-0">{t('models.matrix.title')}</h2>
          <span className="badge badge-neutral font-mono-num">
            {allHubModels.length} models × {nodes.length} nodes
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-subtle)' }}>
                <th className="py-2.5 px-4 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('models.matrix.model')}
                </th>
                <th className="py-2.5 px-4 font-medium" style={{ color: 'var(--text-muted)' }}>
                  {t('models.matrix.provider')}
                </th>
                {nodes.map((node) => (
                  <th
                    key={node.index}
                    className="py-2.5 px-3 font-medium text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {node.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allHubModels.length === 0 ? (
                <tr>
                  <td
                    colSpan={2 + nodes.length}
                    className="py-10 text-center"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('common.empty')}
                  </td>
                </tr>
              ) : (
                allHubModels.map((item) => (
                  <tr key={item.slug} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                    <td className="py-2.5 px-4 font-mono-num font-medium">{item.slug}</td>
                    <td className="py-2.5 px-4">
                      <span className="badge badge-neutral">{item.providerName}</span>
                    </td>
                    {nodes.map((node) => {
                      const seen = node.models?.includes(item.slug) || node.models?.includes(item.model)
                      return (
                        <td key={node.index} className="py-2.5 px-3 text-center">
                          {seen ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface-card overflow-hidden">
        <div className="px-4 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14px] font-semibold m-0">{t('models.groups.title')}</h2>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>{t('models.groups.add')}</span>
          </button>
        </div>

        <div className="p-4">
          {groups.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {t('common.empty')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {groups.map((group) => (
                <div key={group.id} className="subtle-card p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-semibold font-mono-num">{group.name}</span>
                        <span className="badge badge-accent font-mono-num">{group.routing}</span>
                        <span className="badge badge-neutral">{group.source}</span>
                      </div>
                      {group.note && (
                        <p className="text-[12px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
                          {group.note}
                        </p>
                      )}
                    </div>
                    {group.source === 'custom' && (
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={() => setDeleteGroupId(group.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.models.map((m) => (
                      <span key={m} className="badge badge-neutral font-mono-num">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('models.groups.add')}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="create-group-form"
              className="btn btn-primary"
              disabled={savingGroup || !groupName.trim() || groupModels.length === 0}
            >
              {savingGroup ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <form id="create-group-form" onSubmit={handleCreateGroup} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('models.groups.name')}
              </label>
              <input
                className="field-input font-mono-num"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="coding-fast"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('models.groups.routing')}
              </label>
              <select
                className="field-input font-mono-num"
                value={groupRouting}
                onChange={(e) => setGroupRouting(e.target.value)}
              >
                {(routes.length ? routes : ['smart', 'order', 'rotate', 'fast', 'free']).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('models.groups.note')}
            </label>
            <input className="field-input" value={groupNote} onChange={(e) => setGroupNote(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('models.groups.models')}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[220px] overflow-y-auto">
              {allHubModels.map((item) => {
                const picked = groupModels.includes(item.slug)
                return (
                  <label
                    key={item.slug}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[12px] font-mono-num cursor-pointer"
                    style={{
                      backgroundColor: picked ? 'var(--bg-active)' : 'var(--bg-surface)',
                      borderColor: picked ? 'var(--accent)' : 'var(--border)'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={picked}
                      onChange={() =>
                        setGroupModels((prev) =>
                          prev.includes(item.slug)
                            ? prev.filter((x) => x !== item.slug)
                            : [...prev, item.slug]
                        )
                      }
                    />
                    <span className="truncate">{item.slug}</span>
                  </label>
                )
              })}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteGroupId !== null}
        onClose={() => setDeleteGroupId(null)}
        onConfirm={handleDeleteGroup}
        title={t('models.groups.deleteTitle')}
        description={t('models.groups.deleteDesc')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={deletingGroup}
      />
    </div>
  )
}
