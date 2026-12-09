# dsh-go-usageorb

[![npm](https://img.shields.io/npm/v/dsh-go-usageorb.svg)](https://www.npmjs.com/package/dsh-go-usageorb)
[![license](https://img.shields.io/npm/l/dsh-go-usageorb.svg)](LICENSE)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-2aa198.svg)](https://github.com/topics/dsh-plugin)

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

从 [Releases](https://github.com/xingxue-ux/dsh-go-usageorb/releases) 下载 `dsh-go-usageorb-0.5.0.tgz`：

```sh
dsh plugin --profile web add ./dsh-go-usageorb-0.5.0.tgz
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
