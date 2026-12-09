# dsh-go-usageorb

[![npm](https://img.shields.io/npm/v/dsh-go-usageorb.svg)](https://www.npmjs.com/package/dsh-go-usageorb)
[![license](https://img.shields.io/npm/l/dsh-go-usageorb.svg)](LICENSE)

给 DSH Go 用的悬浮用量球：显示 Mistral 订阅额度，点开看本机 token 消耗。数据全部留在本机。

A floating usage orb for DSH Go. It shows your Mistral plan budget and local token totals; nothing leaves the machine.

```sh
dsh plugin --profile web add dsh-go-usageorb
```

装完在 `$DSH_HOME/dsh-go/ui.json` 里放上 `shell.overlay` 座位（见下），球就出现在界面上。

## 显示什么

- **球上**：当前选中指标的百分比，环形进度跟着走；超过 80% 转橙，超过 95% 转红。
- **点开卡片**：API / Vibe 两本预算的百分比与上限金额、重置日期，以及今日 / 本月 token。
- **额度拿不到时**：球退化成今日 token 数，卡片提示去配置凭据，不会显示成空。

## 怎么用

| 操作 | 效果 |
|---|---|
| 单击球 | 展开 / 收起卡片 |
| 双击球 | 在 API 和 Vibe 之间切换显示 |
| 拖动 | 松手自动吸附到左壁或右壁，位置记住 |
| 键盘弹出 | 球让到键盘上沿之上，收起后回原位 |

## 安装

主机需要 DSH ≥ 0.2.1-rc.2，且带 dsh-go 桥接。

### 从 npm（推荐）

```sh
dsh plugin --profile web add dsh-go-usageorb
```

### 从 Release 的 tgz

从 [Releases](https://github.com/xingxue-ux/dsh-go-usageorb/releases) 下载 `dsh-go-usageorb-0.5.1.tgz`：

```sh
dsh plugin --profile web add ./dsh-go-usageorb-0.5.1.tgz
```

DSH Go 也可以在「设置 → 插件 → 从本地导入」里直接选这个 tgz。

### 直接从仓库

```sh
dsh plugin --profile web add https://github.com/xingxue-ux/dsh-go-usageorb
```

然后在 `$DSH_HOME/dsh-go/ui.json` 里把它放到浮层座位：

```json
{
  "version": 1,
  "plugins": {
    "seats": {
      "shell.overlay": {
        "dsh-go-usageorb": "island"
      }
    }
  }
}
```

改完保存，App 一两秒内会重新读取，不需要重启。卸载：

```sh
dsh plugin --profile web remove dsh-go-usageorb
```

## 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `USAGE_ORB_KEY_REF` | `MISTRAL_API_KEY` | 走 `credentials` 服务解析的凭据名，取不到时退回同名环境变量 |
| `USAGE_ORB_BASES` | `https://api.mistral.ai,http://127.0.0.1:8788` | 额度接口的基址，按顺序尝试 |

凭据不会从 `.credentials.yaml` 之类文件里读取，也不会写进视图或日志。

## 和 Mistral 计费路由代理一起用

本插件**不依赖**代理：单独装上也能直连 `api.mistral.ai` 查到预算。

但如果本机装了给请求补 `metadata.call_source` 的注入代理（例如 `mistral-fandai`），Mistral 会把调用记到 **vibe_budget**，而不是那个更容易打满的 api_budget。这时浮标的价值才完整——同一块卡片里同时看到两本账：

| 组件 | 负责 |
|---|---|
| `dsh-go-usageorb`（本插件） | 只读展示：两本预算的百分比、上限、重置日，以及本机 token |
| 反代（如 `mistral-fandai`） | 计费路由：给请求补 `metadata.call_source`，让第三方客户端的调用落在 Vibe 额度上 |

### 一起安装

反代在 [xingxue-ux/mistral-fandai](https://github.com/xingxue-ux/mistral-fandai)，自带 `install.sh`；浮标从 npm 装。两条命令，顺序无所谓：

```sh
# 1. 计费路由：反代 + 看护进程
git clone https://github.com/xingxue-ux/mistral-fandai.git
cd mistral-fandai && sh install.sh

# 2. 只读展示：额度球
dsh plugin --profile web add dsh-go-usageorb
```

装完重启一次引擎，反代的看护进程才会被巡逻插件拉起来。

代理默认监听 `127.0.0.1:8788`，而这个插件的 `USAGE_ORB_BASES` 默认值就是 `https://api.mistral.ai,http://127.0.0.1:8788`，所以两件都装好时不需要额外配置。代理换了端口就显式指定：

```sh
USAGE_ORB_BASES="http://127.0.0.1:8788,https://api.mistral.ai"
```

两个插件各自独立安装、独立卸载：只装浮标不会启动任何代理，只装代理也不影响浮标（浮标会退化成只显示 token）。

## 数据来源

- **额度**：`GET /v1/billing/budget`，返回 `api_budget` 与 `vibe_budget` 两本账。这是 Mistral 的公开 beta 路由，随时可能变动；拿不到就按上面的降级处理。
- **token**：扫描 `$DSH_HOME/sessions` 下的会话日志（含 zstd 压缩的 `.jsonl`），只取每条 assistant 消息的 `usage`，按消息 id 去重（fork 出来的会话会复制历史），按天聚合。只读，不修改任何会话文件。

## 已知限制

- 卡片区域的点按在这层 WebView 里收不到，所以指标切换靠**双击球**，卡片里不再放可点控件。
- 系统键盘是独立窗口，画在应用窗口之上，球盖不住它，只能让位到键盘上沿。
- 首次加载要扫一遍会话日志，数据多时球上会先显示 `…` 几秒。

## 开发

```sh
node --check index.js
node --check client.js
```

Host 半边（`index.js`）提供 `GET /usage-orb/snapshot`；Client 半边（`client.js`）把浮层注册到 `shell.overlay`。
