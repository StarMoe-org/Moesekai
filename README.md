<p align="center">
  <a href="https://pjsk.moe">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="web/public/brand/moesekai-full-dark.png" />
      <source media="(prefers-color-scheme: light)" srcset="web/public/brand/moesekai-full.png" />
      <img src="web/public/brand/moesekai-full.png" alt="Moesekai by Fantasy bubble" width="420" />
    </picture>
  </a>
</p>

<p align="center">
  面向《Project SEKAI: COLORFUL STAGE!》的社区资料库与工具站
</p>

<p align="center">
  <a href="https://pjsk.moe"><strong>在线访问 pjsk.moe</strong></a> ·
  <a href="docs/ENVIRONMENT.md">部署与环境变量</a> ·
  <a href="docs/CREDITS.md">致谢与版权</a> ·
  <a href="LICENSE">AGPL-3.0</a>
</p>

---

## 功能概览

- **资料库**：卡牌、乐曲与谱面预览、活动、卡池、角色、服装（含 3D）、称号、贴纸、漫画、区域小人（Spine 舞台与导出）、剧情背景、烤森（MySEKAI）与资源浏览
- **剧情与演出**：剧情阅读与检索、Live2D 剧情播放器、剧情创作工坊、Live2D 模型预览、3D MV 预览与歌词页
- **活动与工具**：实时榜线与预测、组卡推荐与对比、控分计算、抽卡模拟、表情包制作
- **个人与小游戏**：账号数据管理（StarMoe 通行证 / Haruki）、猜曲绘、听歌猜曲、猜角色
- **界面体验**：支持中 / 英 / 日三语与 Material 3 Expressive 角色动态配色

## 技术栈

- **前端 (`web/`)**：Next.js 16（standalone）、React 19、TypeScript、Tailwind CSS 4
- **后端 (`main.go`, `internal/`)**：Go（`net/http`），负责 Masterdata / API、同源反向代理、HTML 磁盘缓存与静态资源归档

## 快速开始

### 本地开发

需要 Go 1.21+、Node.js 22+ 与 Bun：

```bash
bun install
go run .                 # 启动 Go 后端 (:8080)
bun run --cwd web dev    # 启动前端 (:3000)
```

或使用 Docker Compose：

```bash
docker compose -f docker-compose.dev.yml up
```

### Docker 部署

```bash
docker build -t moesekai -f Dockerfile .
docker volume create moesekai-data

docker run -d \
  --name moesekai \
  --restart unless-stopped \
  -p 8080:8080 \
  -e PORT=8080 \
  -v moesekai-data:/app/data \
  moesekai
```

完整部署方式（含独立后端镜像、探针与全部环境变量）见 [部署与环境变量](docs/ENVIRONMENT.md) 与 [`.env.example`](.env.example)。

## 相关文档

- [部署与环境变量](docs/ENVIRONMENT.md)
- [致谢与版权声明](docs/CREDITS.md)
- [账号体系说明](docs/account-system.md)
- [版本与发版机制](docs/VERSIONING.md)
- [Moly 资源接入](docs/moly-integration.md)
- [部署回滚指南](docs/DEPLOYMENT_ROLLBACK.md)

## 免责声明与开源协议

- 本项目为非盈利开源项目，游戏素材版权归 **SEGA / Colorful Palette** 及各自权利人所有，详见 [致谢与版权声明](docs/CREDITS.md)。
- 项目包含大量由 AI 辅助生成的代码，按原样提供，生产部署前请自行审查与测试。
- 开源协议：**[AGPL-3.0](LICENSE)**。
