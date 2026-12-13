# Magpie Fleet

本地 Web 控制台，用来统一管理一台中心 Magpie 网关和多台 Linux 节点上的 CLI 智能体（Codex CLI、Claude Code、OpenCode 等）。上游供应商与 API Key 只配置在中心网关，各工作节点通过专属 Gateway Key 共享模型目录与路由策略。

Fleet 通过非交互 SSH 调度中心节点和各工作节点。推理流量由节点直接发往中心网关，关闭 Fleet 后各 CLI 照常工作。

## 界面预览

### 机群总览（浅色主题）

![机群总览](docs/screenshots/overview-light.png)

### 节点与多智能体工作台

![节点与多智能体工作台](docs/screenshots/nodes-workbench.png)

### 中心网关供应商与全量模型管理

![中心网关供应商](docs/screenshots/providers-hub.png)

### 全局模型矩阵与路由组

![模型与路由组](docs/screenshots/models-matrix.png)

### 用量、额度与错误诊断（深色主题 · English）

![用量与错误诊断](docs/screenshots/usage-dark.png)

## 核心特性（V2.0）

- **机群总览与观测** 直接读取中心网关 `usage.jsonl` 与 `magpie quota --json`，展示 24h / 3d / 7d 请求趋势、成功率、TTFT P50 / P95、缓存命中率、供应商余额窗口与 4xx / 5xx 错误明细。
- **多 CLI 智能体工作台** 闭环支持 **Codex CLI**、**Claude Code**、**OpenCode** 的版本探测、配置漂移检测、变更 Diff 预览、带时间戳 `0600` 备份与安全合并写入、一键回滚、默认模型切换及按需安装升级，并自动展示节点上的其他 CLI（`kimi`、`pi`、`gemini`、`dsh`、`aider`）。
- **一键节点接入向导** 通过 SSE 实时进度流完成 SSH 探活、CLI 探测、缺失安装、中心网关签发专属 Gateway Key、备份合并配置、写入清单及目录校验。
- **中心网关供应商与路由组** 支持官方预设与自定义兼容中转（`responses`、`url`、`anthropic`、`gemini`），支持添加前探测上游全量模型、按模型精细开关、连通性测试、密钥通过 SSH stdin 轮换（不落命令行参数）以及跨供应商路由组管理。
- **网关密钥与限额** 签发、吊销中心网关 Gateway Key，按密钥限制允许模型并设置日 / 周 / 月 Token 与费用限额。
- **界面体验** 内置简体中文 / English 切换、浅色 / 深色 / 跟随系统主题、`Ctrl+K` 快捷指令面板，支持首次启动无配置文件的浏览器初始化向导。

## 快速开始

管理机需要 Node.js 24+、npm 与 OpenSSH 客户端。各 Linux 节点需要 Python 3 和 `base64`，并已配置 SSH 免密登录与已知主机密钥。[Magpie 文档](https://github.com/yetone/magpie/blob/main/docs/reference.md#providers-and-the-gateway)

```sh
git clone https://github.com/acm-py/magpie-fleet.git
cd magpie-fleet
npm ci
npm start
```

打开 [http://127.0.0.1:3745](http://127.0.0.1:3745)。若本机尚未创建 `~/.magpie-fleet/config.json`，页面会自动弹出初始化向导，也可手动复制 `config.example.json` 到 `~/.magpie-fleet/config.json`（或通过 `FLEET_CONFIG` 指定路径）。

| 字段 | 用途 |
| --- | --- |
| `gateway` | 中心网关地址 `host:port`，例如 `hub.example.net:3425` |
| `https` | 网关启用 HTTPS 时设为 `true`，加密私网默认使用 `false` |
| `nodes[].name`、`region` | 节点展示名称与地区标签 |
| `host` | `user@host` 或本机 SSH 配置别名 |
| `cli` | Codex 可执行文件名或绝对路径 |
| `magpie` | 仅在中心网关节点填写 Magpie 可执行路径 |
| `alias` | 可选，SSH `HostKeyAlias` |
| `user` | 可选，通过 `sudo -Hu` 切换账户操作目标用户目录 |
| `gatewayKeyId`、`gatewayKeyName` | 可选，自动记录该节点绑定的中心网关密钥标识 |

## 项目架构与开发命令

- `src/shared/contracts.ts` 前后端共享 TypeScript 类型契约。
- `src/server/` Node.js 零依赖 HTTP + SSE 服务，按领域拆分为 `config.ts`、`ssh.ts`、`hub.ts`、`vendors.ts`、`groups.ts`、`agents.ts`、`settings.ts`、`telemetry.ts`、`index.ts`。
- `src/web/` Vite + React 19 + TypeScript + Tailwind CSS v4 + Lucide 图标前端应用，编译输出到 `dist/web/`。

常用脚本

- `npm run check` 同时执行前后端严格 TypeScript 类型检查。
- `npm run build` 构建后端到 `dist/server/` 与前端到 `dist/web/`。
- `npm run dev:web` 启动 Vite 前端热更新开发服务器（代理 `/api` 到 `127.0.0.1:3745`）。
- `npm start` 自动构建并启动本机控制台 `http://127.0.0.1:3745`。

## 安全与隐私

- 服务仅绑定 `127.0.0.1:3745`，启用严格 Origin 校验与 CSP 响应头。
- 供应商上游 API Key 全程经 SSH stdin 传给中心网关，不进入远端 CLI 参数。
- 节点真实清单、SSH 密钥与配置文件均保存在仓库之外，请保持 `~/.magpie-fleet/config.json` 权限为 `0600`。

## 许可证

[MIT](LICENSE) · 独立开源项目，基于 [Magpie](https://github.com/yetone/magpie) 构建。
