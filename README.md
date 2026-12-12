# Magpie Fleet

用一个本地 Web 控制台管理多台 Linux 主机上的 Codex 和共享 Magpie 网关。适合已经通过 SSH 管理开发机，希望统一刷新模型目录、核对各节点模型权限的个人开发者。

Fleet 通过 SSH 调用节点上的 Codex 和 Python，并在中心节点上运行 Magpie CLI。模型请求从各节点直接发往网关。关闭控制台后，Codex 仍可使用网关。

## 快速开始

管理机需要 Node.js 24 或更新版本、npm、Git 和 OpenSSH 客户端。每台 Linux 节点需要 Codex CLI、Python 3 和 `base64`。先为各节点配置好共享网关，并确认管理机能以非交互方式登录各节点。Fleet 使用严格的 SSH 主机密钥检查。[Magpie 共享网关文档](https://github.com/yetone/magpie/blob/main/docs/reference.md#providers-and-the-gateway)

```sh
git clone https://github.com/acm-py/magpie-fleet.git
cd magpie-fleet
npm ci
node -e "const fs=require('node:fs'), dir=require('node:os').homedir()+'/.magpie-fleet'; fs.mkdirSync(dir,{recursive:true}); fs.copyFileSync('config.example.json',dir+'/config.json',fs.constants.COPYFILE_EXCL)"
```

编辑 `~/.magpie-fleet/config.json`。Windows 用户可以在 `%USERPROFILE%\.magpie-fleet` 找到它。复制命令会保留已有配置。也可通过环境变量 `FLEET_CONFIG` 指定其他文件路径。

| 字段 | 用途 |
| --- | --- |
| `gateway` | 共享网关的 `主机名:端口`，例如 `hub.example.net:3425` |
| `https` | 网关使用 HTTPS 时设为 `true`。默认 HTTP 适用于加密私网 |
| `nodes[].name`、`region` | 卡片展示名称和地区 |
| `host` | `用户@主机` 或本机 SSH 配置中的别名 |
| `cli` | Codex 可执行文件名或绝对路径。远程登录环境的 PATH 可能和终端不同 |
| `magpie` | 只在一个中心节点填写 Magpie 可执行文件名或绝对路径。SSH 登录用户应为网关运行用户 |
| `alias` | 可选，对应 SSH `HostKeyAlias` |
| `user` | 可选，通过 `sudo -Hu` 以指定账户检测 Codex，需要已有的非交互授权 |

每个节点使用独立网关密钥。将下列字段合并到节点的 `~/.codex/config.toml`，替换域名和模型 ID。使用双引号和单行字段，保留一组活动的网关配置。`MAGPIE_API_KEY` 需要在远程非交互环境中可用。Fleet 也支持已有的 `experimental_bearer_token` 配置。

```toml
model_provider = "magpie"
model = "provider/model"

[model_providers.magpie]
name = "magpie"
base_url = "http://hub.example.net:3425/v1"
model_catalog_url = "http://hub.example.net:3425/v1/codex/models"
env_key = "MAGPIE_API_KEY"
wire_api = "responses"
supports_websockets = false
```

在项目目录运行 `npm start`，打开 [本地控制台](http://127.0.0.1:3745)。修改节点清单后重启 Fleet。开发时运行 `npm run check` 检查 TypeScript。

## 日常操作

- **重新检测** 通过 SSH 读取 Codex 版本、默认模型和可见模型。首包延迟从节点请求目录开始计时。实际推理可用性需要单独调用模型验证。
- **同步模型目录** 在中心节点执行 `magpie sync`，随后重新读取每台机器的目录。供应商下架的模型可能从目录中消失。
- **网关设置** 读取 Magpie 当前支持的选项。可逐项调整请求脱敏、个人信息脱敏、统计上报、用量统计上报、图像分辨率和优先搜索方式。保存会影响共享网关。Fleet 写入后回读结果，支持逐项恢复默认值。

## 排查与隐私

- 节点检测失败时，检查 `ssh -o BatchMode=yes <host> codex --version`、Python 3 和目录 URL。URL 需要与 `gateway`、`https` 及 `/v1/codex/models` 完全匹配。节点使用直连访问目录。
- 设置读取失败时，在中心节点确认 `magpie settings list --json` 可用。该命令的原始输出可能包含私人信息，提交 Issue 前请先脱敏。
- Fleet 仅监听 `127.0.0.1:3745`，供本机单用户使用。请保持控制台仅本机可访问。网关密钥由节点就地读取。真实清单、SSH 配置和密钥应保存在仓库外。

## 许可证

[MIT](LICENSE) · 独立社区项目，依赖 [Magpie](https://github.com/yetone/magpie) 和 [Codex](https://github.com/openai/codex)。
