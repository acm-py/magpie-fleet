import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  HubStatus,
  InventoryResponse,
  NodeInspection,
  RoutingGroup,
  RoutingStrategy,
  SettingField,
  TelemetrySummary,
  Vendor
} from '../shared/contracts.js'
import { api } from './api.ts'
import { AppShell } from './components/AppShell.tsx'
import { CommandPalette, type NavPage } from './components/CommandPalette.tsx'
import { SetupWizard } from './components/SetupWizard.tsx'
import { useToast } from './components/Toast.tsx'
import { useI18n } from './i18n.tsx'
import { ModelsPage } from './pages/ModelsPage.tsx'
import { NodesPage } from './pages/NodesPage.tsx'
import { OverviewPage } from './pages/OverviewPage.tsx'
import { ProvidersPage } from './pages/ProvidersPage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { UsagePage } from './pages/UsagePage.tsx'
import { useTheme } from './theme.tsx'

const validPages = new Set<NavPage>(['overview', 'nodes', 'providers', 'models', 'usage', 'settings'])

function readHashPage(): NavPage {
  const raw = window.location.hash.replace(/^#/, '') as NavPage
  return validPages.has(raw) ? raw : 'overview'
}

export function App() {
  const { t, locale, setLocale } = useI18n()
  const { resolved, setPreference } = useTheme()
  const toast = useToast()

  const [page, setPage] = useState<NavPage>(readHashPage)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [onboardSignal, setOnboardSignal] = useState(0)

  const [inventory, setInventory] = useState<InventoryResponse | null>(null)
  const [bootLoading, setBootLoading] = useState(true)

  const [hubStatus, setHubStatus] = useState<HubStatus | null>(null)
  const [manageOpen, setManageOpen] = useState(false)
  const [nodes, setNodes] = useState<NodeInspection[]>([])
  const [hubModels, setHubModels] = useState<string[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  const [routes, setRoutes] = useState<RoutingStrategy[]>([])
  const [groups, setGroups] = useState<RoutingGroup[]>([])
  const [settingsFields, setSettingsFields] = useState<SettingField[]>([])
  const [telemetry, setTelemetry] = useState<TelemetrySummary | null>(null)
  const [telemetryWindow, setTelemetryWindow] = useState<24 | 72 | 168>(24)

  const [selectedNodeIndex, setSelectedNodeIndex] = useState(0)
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null)

  const [loadingNodes, setLoadingNodes] = useState(false)
  const [loadingVendors, setLoadingVendors] = useState(false)
  const [loadingTelemetry, setLoadingTelemetry] = useState(false)
  const [loadingSettings, setLoadingSettings] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [upgradingHub, setUpgradingHub] = useState(false)

  const navigate = useCallback((next: NavPage) => {
    setPage(next)
    if (window.location.hash !== `#${next}`) {
      window.history.replaceState(null, '', `#${next}`)
    }
  }, [])

  useEffect(() => {
    const onHash = () => setPage(readHashPage())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const loadNodes = useCallback(async () => {
    setLoadingNodes(true)
    try {
      const [inv, nodeRes] = await Promise.all([api.getInventory(), api.getNodes()])
      setInventory(inv)
      setNodes(nodeRes.nodes)
      setHubModels(nodeRes.hubModels)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to inspect nodes')
    } finally {
      setLoadingNodes(false)
    }
  }, [toast])

  const loadVendors = useCallback(
    async (discover = true) => {
      setLoadingVendors(true)
      try {
        const res = await api.listVendors(discover)
        setVendors(res.vendors)
        setRoutes(res.routes)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to load providers')
      } finally {
        setLoadingVendors(false)
      }
    },
    [toast]
  )

  const loadTelemetry = useCallback(
    async (windowHours: 24 | 72 | 168) => {
      setLoadingTelemetry(true)
      try {
        const res = await api.getTelemetry(windowHours)
        setTelemetry(res)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to load telemetry')
      } finally {
        setLoadingTelemetry(false)
      }
    },
    [toast]
  )

  const loadGroups = useCallback(async () => {
    try {
      const res = await api.listGroups()
      setGroups(res.groups)
      if (res.routes.length) setRoutes(res.routes)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load routing groups')
    }
  }, [toast])

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true)
    try {
      const res = await api.getSettings()
      setSettingsFields(res.fields)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load settings')
    } finally {
      setLoadingSettings(false)
    }
  }, [toast])

  const loadHub = useCallback(
    async (checkUpdate = false) => {
      try {
        const [status, manage] = await Promise.all([
          api.getHubStatus(checkUpdate),
          api.getManageStatus()
        ])
        setHubStatus(status)
        setManageOpen(manage.open)
      } catch {
        // keep existing hub state
      }
    },
    []
  )

  const hydrateConfigured = useCallback(async () => {
    await Promise.all([
      loadHub(false),
      loadNodes(),
      loadVendors(true),
      loadTelemetry(telemetryWindow)
    ])
  }, [loadHub, loadNodes, loadVendors, loadTelemetry, telemetryWindow])

  useEffect(() => {
    api
      .getInventory()
      .then(async (inv) => {
        setInventory(inv)
        setBootLoading(false)
        if (inv.configured) {
          await hydrateConfigured()
        }
      })
      .catch((error) => {
        setBootLoading(false)
        toast.error(error instanceof Error ? error.message : 'Failed to load inventory')
      })
  }, [])

  useEffect(() => {
    if (!inventory?.configured) return
    if (page === 'models' && groups.length === 0) {
      void loadGroups()
    }
    if (page === 'settings' && settingsFields.length === 0) {
      void loadSettings()
    }
  }, [page, inventory?.configured, groups.length, settingsFields.length, loadGroups, loadSettings])

  const handleRefresh = async () => {
    if (!inventory?.configured) return
    const tasks: Array<Promise<unknown>> = [loadHub(false), loadNodes(), loadVendors(true), loadTelemetry(telemetryWindow)]
    if (page === 'models') tasks.push(loadGroups())
    if (page === 'settings') tasks.push(loadSettings())
    await Promise.all(tasks)
  }

  const handleSyncCatalog = async () => {
    setSyncing(true)
    try {
      await api.syncCatalog()
      toast.success(locale === 'zh' ? '中心网关模型目录已同步' : 'Hub catalog synchronized')
      await Promise.all([loadVendors(true), loadNodes()])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Catalog sync failed')
    } finally {
      setSyncing(false)
    }
  }

  const handleUpgradeHub = async () => {
    setUpgradingHub(true)
    try {
      const res = await api.upgradeHub()
      setHubStatus(res.status)
      toast.success(
        locale === 'zh'
          ? `中心 Magpie 已升级至 v${res.status.version}`
          : `Hub Magpie upgraded to v${res.status.version}`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Hub upgrade failed')
    } finally {
      setUpgradingHub(false)
    }
  }

  const handleToggleManage = async () => {
    try {
      if (manageOpen) {
        await api.closeManage()
        setManageOpen(false)
        toast.info(locale === 'zh' ? '已关闭本地 Magpie 管理隧道' : 'Closed local Magpie tunnel')
      } else {
        const res = await api.openManage()
        setManageOpen(true)
        window.open(res.url, '_blank', 'noopener,noreferrer')
        toast.success(`${t('hub.tunnelOpened')} (${res.url})`)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Tunnel toggle failed')
    }
  }

  const handleNodeUpdated = useCallback((updated: NodeInspection) => {
    setNodes((prev) => prev.map((item) => (item.index === updated.index ? updated : item)))
  }, [])

  const driftCount = useMemo(
    () => nodes.reduce((sum, n) => sum + n.agents.filter((a) => a.drift).length, 0),
    [nodes]
  )

  if (bootLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center" style={{ backgroundColor: 'var(--bg-shell)' }}>
        <div className="text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
          {t('common.loading')}
        </div>
      </div>
    )
  }

  if (!inventory?.configured) {
    return (
      <SetupWizard
        onCompleted={(inv) => {
          setInventory(inv)
          void hydrateConfigured()
        }}
      />
    )
  }

  return (
    <>
      <AppShell
        page={page}
        onNavigate={navigate}
        hubStatus={hubStatus}
        gatewayDisplay={inventory.gateway}
        syncing={syncing}
        refreshing={loadingNodes || loadingVendors || loadingTelemetry}
        upgradingHub={upgradingHub}
        manageOpen={manageOpen}
        onSyncCatalog={handleSyncCatalog}
        onRefresh={handleRefresh}
        onUpgradeHub={handleUpgradeHub}
        onToggleManage={handleToggleManage}
        onOpenPalette={() => setPaletteOpen(true)}
        driftCount={driftCount}
      >
        {page === 'overview' && (
          <OverviewPage
            nodes={nodes}
            vendors={vendors}
            telemetry={telemetry}
            loadingNodes={loadingNodes}
            loadingTelemetry={loadingTelemetry}
            onOpenNode={(index) => {
              setSelectedNodeIndex(index)
              navigate('nodes')
            }}
            onOpenUsage={() => navigate('usage')}
            onOpenProviders={() => navigate('providers')}
          />
        )}

        {page === 'nodes' && (
          <NodesPage
            nodes={nodes}
            inventory={inventory}
            hubModels={hubModels}
            selectedNodeIndex={selectedNodeIndex}
            onSelectNode={setSelectedNodeIndex}
            onNodeUpdated={handleNodeUpdated}
            onReloadAll={loadNodes}
            loading={loadingNodes}
            onboardSignal={onboardSignal}
          />
        )}

        {page === 'providers' && (
          <ProvidersPage
            vendors={vendors}
            routes={routes}
            selectedVendorId={selectedVendorId}
            onSelectVendor={setSelectedVendorId}
            onVendorsUpdated={(nextVendors, nextRoutes) => {
              setVendors(nextVendors)
              if (nextRoutes) setRoutes(nextRoutes)
              const slugs: string[] = []
              for (const v of nextVendors) {
                for (const m of v.models) slugs.push(`${v.id}/${m}`)
              }
              setHubModels(slugs)
            }}
            loading={loadingVendors}
          />
        )}

        {page === 'models' && (
          <ModelsPage
            vendors={vendors}
            nodes={nodes}
            groups={groups}
            routes={routes}
            onGroupsUpdated={setGroups}
            onNodeUpdated={handleNodeUpdated}
          />
        )}

        {page === 'usage' && (
          <UsagePage
            telemetry={telemetry}
            windowHours={telemetryWindow}
            loading={loadingTelemetry}
            onChangeWindow={(hours) => {
              setTelemetryWindow(hours)
              void loadTelemetry(hours)
            }}
          />
        )}

        {page === 'settings' && (
          <SettingsPage
            hubStatus={hubStatus}
            fields={settingsFields}
            loading={loadingSettings}
            upgradingHub={upgradingHub}
            manageOpen={manageOpen}
            onFieldUpdated={(updated) =>
              setSettingsFields((prev) =>
                prev.map((item) => (item.key === updated.key ? updated : item))
              )
            }
            onCheckHubUpdate={async () => {
              await loadHub(true)
              toast.info(locale === 'zh' ? '已完成版本检查' : 'Update check complete')
            }}
            onUpgradeHub={handleUpgradeHub}
            onToggleManage={handleToggleManage}
          />
        )}
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        nodes={nodes}
        vendors={vendors}
        onNavigate={navigate}
        onSelectNode={(index) => {
          setSelectedNodeIndex(index)
          navigate('nodes')
        }}
        onSelectVendor={(id) => {
          setSelectedVendorId(id)
          navigate('providers')
        }}
        onSyncCatalog={handleSyncCatalog}
        onOpenOnboard={() => {
          navigate('nodes')
          setOnboardSignal((prev) => prev + 1)
        }}
        onToggleTheme={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}
        onToggleLocale={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
      />
    </>
  )
}
