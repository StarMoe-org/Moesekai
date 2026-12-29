# 环境变量与部署配置

本文档汇总 Moesekai 的后端 / 前端环境变量与 Docker 部署说明。更多可选构建参数（如 Live2D 剧情播放器、3D 服装、赞助商回调等）见根目录 [`.env.example`](../.env.example) 与 [`Dockerfile`](../Dockerfile)。

## 环境变量

### 基础后端配置（Go API Server）

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PORT` | 后端监听端口 | `8080` |
| `NEXTJS_PORT` | 全量镜像内部 Next.js 监听端口（必须与外部 Go `PORT` 不同） | `3000` |
| `MASTER_DATA_PATH` | 可选本地 masterdata 缓存路径；本地文件缺失时 Go API 会从远端数据源加载 | `./data/master` |
| `STATIC_ARCHIVE_DIR` | Next.js 静态文件归档持久化目录；全量容器启动时自动增量归档 `.next/static`，避免更新后在线客户端加载旧 Chunk 出现 404 | `./data/static_archive` |
| `STATIC_CACHE_MAX_DAYS` | 静态归档产物保留天数；`0` 禁用过期清理，其他值须为非负整数 | `30` |
| `HTML_CACHE_DIR` | HTML 响应磁盘缓存目录（不可关闭）；留空时回落至默认路径 | 容器内 `/app/data/html_cache`，否则 `./data/html_cache` |
| `MOESEKAI_API_URL` | `moesekai-api`（登录与猜歌曲）的内网地址，例如 `http://moesekai-api.zeabur.internal:8080` | 空（相关路由返回 503） |

**`MOESEKAI_API_URL` 转发说明**：设置后 `/api/auth/` 与 `/api/guess-music/` 由 Go 后端同源转发：Cookie、`Set-Cookie` 与跳转地址原样透传，响应流式转发，`X-Forwarded-For` 末尾追加上一跳地址，`CF-Connecting-IP` 保持不变；上游不可达时返回 `502 {"error":"upstream_unavailable"}`，未设置时返回 `503 {"error":"unavailable"}`。

### 前端配置（Next.js Web - standalone）

以下 `NEXT_PUBLIC_*` 变量在 Next.js 构建时写入客户端代码；Docker 构建需通过 `--build-arg` 传入，运行时 `docker run -e` 不会生效。

- **`NEXT_PUBLIC_API_URL`**
  - 关联活动/卡池等 API 的后端基准地址。
  - 使用全量 standalone + 内置反向代理部署时通常留空；前后端分离部署时可设为如 `https://api.pjsk.moe`。
  - 登录（`/api/auth/`）与猜歌曲（`/api/guess-music/`）请求不受此变量影响，始终发往页面同源域名（会话 Cookie 绑定页面域名）。分离部署时，页面域名仍需将这两组路径转发至 Go 后端（Next 内置 `/api/*` 转发指向 `INTERNAL_API_BASE_URL`），再由设置了 `MOESEKAI_API_URL` 的 Go 后端转发到 `moesekai-api`。

- **`NEXT_PUBLIC_MOLY_RESOURCE_BASE`**
  - 烤森对话资源目录的可选覆盖；留空时使用默认目录 `https://assets.pjsk.moe/sekai-extra-assets/`，常规自动部署无需配置。
  - 覆盖值须为不含凭据、query 或 fragment 的 HTTPS 目录且以 `/` 结尾（如 `https://assets.example.com/bucket/`）。
  - 站内 `/moly/<路径>` 由 Next 代理到 `<资源目录><路径>`，无需额外 CDN 路径映射。完整部署要求见 [Moly 接入文档](moly-integration.md)。

- **`NEXT_PUBLIC_LYRICS_BASE_URL`**
  - 歌词目录可选覆盖；未设置时默认使用 `https://translation.exmeaning.com/files/translation/lyrics`（与 `Dockerfile` ARG 默认值一致）。
  - 生产运行与构建只接受不含凭据、query 或 fragment 的 HTTPS URL；开发环境允许显式配置本机回环 HTTP URL。页面与 sitemap 读取同一份 `index.json`，配置无效时会直接失败。
  - CI 或隔离非生产环境可通过 `--build-arg NEXT_PUBLIC_LYRICS_BASE_URL=...` 覆盖（PR CI 使用临时 synthetic HTTPS fixture 验证构建契约，CA 仅通过 BuildKit secret 挂载到构建步骤，不会进入镜像）。

- **`NEXT_PUBLIC_TRANSLATION_ORIGIN`**
  - 可选覆盖翻译文件来源，仅填写 origin（如本地开发 `http://localhost:8081`），不带 `/files/...`；默认 `https://translation.exmeaning.com`。
  - 影响分类译文、活动剧情、卡牌剧情（`cardStory/card_<cardId>.json`）、区域对话（`areaTalk/group_<floor(JP actionSet id / 100)>.json`）及卡池简介（`gachaInfo.json`）。
  - 卡牌剧情与区域对话译文按日文原文匹配，仅在 JP 服、界面语言为 `zh-CN` / `en-US` 且开启翻译时请求，缺失时回退原文；启动译文缓存在 IndexedDB，切换来源后需清除站点数据生效。

---

## Docker 部署

### 1. 全量部署（Go 后端 + Next.js 前端）

全量镜像内置 Go 服务与 Next.js standalone 服务。建议使用挂载到 `/app/data` 的命名卷，以在容器重建后保留 Masterdata、HTML 缓存与旧版静态 Chunk 归档：

```bash
docker build -t moesekai -f Dockerfile .
docker volume create moesekai-data

docker run -d \
  -p 8080:8080 \
  --name moesekai \
  --restart unless-stopped \
  -e PORT=8080 \
  -v moesekai-data:/app/data \
  moesekai
```

- 容器以非 root 用户运行；若改用宿主机 bind mount，宿主目录需允许容器 UID/GID `1000` 写入。
- 生产 HTTPS 应在可信反向代理或负载均衡器终止，仅对外暴露 Go 的 `PORT`（默认 `8080`），不要暴露内部 Next.js 端口。

#### 健康检查探针

- `/healthz`：检查 Go 入口及内部 Next.js 服务是否可用。
- `/readyz`：仅在首份完整 Masterdata 加载完成后返回成功，业务流量应使用此端点作为就绪探针。
- `/internal-healthz/`：容器内部 Next.js 专用端点，不要配置为公网探针。

### 2. 独立后端部署（Go API Server）

前端部署在独立平台时，可使用 `Dockerfile.backend` 构建纯 Go API 服务：

```bash
docker build -t moesekai-backend -f Dockerfile.backend .

docker run -d \
  -p 8080:8080 \
  --name moesekai-backend \
  --restart unless-stopped \
  -e PORT=8080 \
  -v "$(pwd)/data:/app/data" \
  moesekai-backend
```
