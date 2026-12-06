# 月夜狼人杀 Moonlit Werewolf

一个面向简体中文玩家的 PC 网页版狼人杀：真人通过房间码加入，空位由 DeepSeek 或 Kimi
补齐；不配置任何模型密钥也能在浏览器里玩完一局网易式完整流程的本地演示；还可以创建全 AI
观战局，让观察者在席位之外查看 AI 自动完成发言、技能和投票。

![月夜狼人杀首页](docs/screenshots/home.png)

[![CI](https://github.com/XiaoYu-yu/moonlit-werewolf/actions/workflows/ci.yml/badge.svg)](https://github.com/XiaoYu-yu/moonlit-werewolf/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24+-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-11.9+-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-red?style=flat-square&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![简体中文](https://img.shields.io/badge/lang-简体中文-4FC08D?style=flat-square)](<>)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)](docs/CONTRIBUTING.md)

## 项目简介

月夜狼人杀是一个服务端权威的狼人杀 Web 实现，按 1280×720 及以上的 PC 浏览器视口设计：

- 对齐网易狼人杀的完整一局：夜间行动、黎明死讯、首日警长竞选、警长定发言方向、
  发言、放逐投票、遗言、猎人开枪，昼夜循环直到分出胜负。
- 6/9/12 人固定角色预设，支持真人 + AI 混合对局和全 AI 自动观战局。
- 本地演示：不需要 API 和模型密钥，浏览器内的真实规则引擎直接跑完整一局。
- 实时房间：DeepSeek 和 Kimi 驱动 AI 发言与决策，支持四种性格。
- 圆桌对局界面：席位环桌分布、法官播报、发言记录、身份面板和阶段倒计时。
- 完整 REST + Socket.IO 实时同步，内置费用预算、隐私边界和确定性规则兜底。

当前仓库是可安装、可构建的集成候选。房间与计时权威状态目前仍是单 API 进程内存实现，
适合本地试玩和单实例部署；多实例生产版需要在完成外部基础设施验收后再对外宣称。

## 界面预览

以下均为项目真实运行截图（1280×720）。

| 大厅（本地演示）                          | 夜间行动                                 |
| ----------------------------------------- | ---------------------------------------- |
| ![大厅](docs/screenshots/lobby.png)       | ![夜间行动](docs/screenshots/night.png)  |
| **首日警长竞选**                          | **放逐投票**                             |
| ![警长竞选](docs/screenshots/sheriff.png) | ![放逐投票](docs/screenshots/voting.png) |
| **对局结算**                              |                                          |
| ![对局结算](docs/screenshots/result.png)  |                                          |

## 功能特性

### 对局规则

- 6/9/12 人固定角色预设：狼人、预言家、女巫、猎人、守卫、村民。
- 夜间顺序：守卫守护 → 狼人袭击 → 预言家查验 → 女巫用药。
- 女巫首夜自救、守卫连续守护限制、毒猎不能开枪、两轮平票不放逐。
- 首日先上警竞选再公布死讯：上警、警上发言、警下投票、警长票 1.5 倍权重、平票 PK、
  警徽移交或撕毁。
- 警长决定警左/警右发言顺序，本人最后发言并归票；之后每天自动反向。
- 遗言、猎人开枪、阵营胜负判定，昼夜循环直到分出胜负。

### 对局方式

- 本地演示：纯浏览器运行，不联网、不调模型，规则引擎与实时房间完全相同；
  其余席位由本地规则 bot 补齐。
- 实时房间：房间码 + 昵称加入，创建房间需要邀请码；真人掉线后由 AI 接管。
- AI 玩家：Kimi/DeepSeek 真实结构化调用、超时重试、跨供应商备用和确定性兜底，
  可选逻辑型、谨慎型、激进型、娱乐型四种性格。
- 全 AI 观战局：房主不占席位，可查看角色、行动、公开讨论和受限 AI 思路频道。
- 真人与 AI 公开发言写入有界历史，AI 只携带自身短期记忆摘要。

### 界面与体验

- 圆桌对局界面：席位环桌分布，法官播报、发言记录、身份面板、阶段倒计时和暂停控制。
- 阶段感知节拍：身份确认、夜间、投票和公开发言采用不同速度。
- 动效档位、游戏音效和音量设置，支持系统“减少动态效果”。

### 服务与运维

- 服务端权威状态、幂等动作、超时合法兜底、阵营胜负判定。
- BullMQ AI、转写和事件持久化任务边界。
- Redis Lua 原子预留每日/单局预算，超时按保守成本结算。
- 管理端只展示 DeepSeek/Kimi 的服务端真实配置、状态、调用、延迟、错误和费用估算。
- Provider 密钥使用版本化 AES-256-GCM 加密存储。
- Windows 双击启动器、停止器和 DPAPI 密钥保护脚本。
- Docker Compose + Caddy + PostgreSQL + Redis + MinIO 部署基线。

首版不包含账号体系、战绩、好友、支付、公开观战、完整回放和 AI 语音播报。

## 快速开始

### 下载方式

方式一：Git 克隆

```bash
git clone https://github.com/XiaoYu-yu/moonlit-werewolf.git
cd moonlit-werewolf
```

方式二：下载 ZIP

打开 https://github.com/XiaoYu-yu/moonlit-werewolf ，点击绿色 `Code` 按钮，选择
`Download ZIP`，解压后进入 `moonlit-werewolf` 文件夹。

### Windows 一键启动

安装 Node.js 24+ 后，在项目根目录双击：

```text
一键启动狼人杀.cmd
```

脚本会自动安装依赖、构建并启动 Web + API，然后打开：

```text
http://localhost:3000
```

创建实时房间使用的邀请码：

```text
MOONLIT-DEV
```

结束后双击 `停止狼人杀.cmd`。需要真实 AI 时，双击 `配置AI模型.cmd` 粘贴 DeepSeek/Kimi
密钥；不配置也能通过本地演示或规则兜底试玩。

### 两种对局入口

| 入口     | 是否需要 API / 模型密钥 | 说明                                                              |
| -------- | ----------------------- | ----------------------------------------------------------------- |
| 本地演示 | 都不需要                | 浏览器内直接跑完整一局，其余席位为不调用模型的本地规则 bot        |
| 实时房间 | 需要 API                | 真人 + AI 对局；配置密钥后 AI 由 Kimi/DeepSeek 驱动，否则规则兜底 |

### 手动启动

```bash
corepack enable
pnpm install
pnpm build:packages
pnpm --filter @werewolf/database db:generate
pnpm --filter @werewolf/api build
pnpm --filter @werewolf/api start
```

再开一个终端：

```bash
pnpm --filter @werewolf/web dev
```

访问 `http://localhost:3000`。

更完整的使用说明见 [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md)。

## 文档导航

| 文档                                  | 说明                                 |
| ------------------------------------- | ------------------------------------ |
| [下载与使用](docs/GETTING_STARTED.md) | 下载、安装、启动、配置 AI 密钥       |
| [生产部署](docs/DEPLOYMENT.md)        | Docker Compose、VPS、HTTPS、环境变量 |
| [架构说明](docs/ARCHITECTURE.md)      | 技术栈、服务划分、规则引擎、接口     |
| [常见问题](docs/FAQ.md)               | 下载、密钥、AI 兜底、公网部署等      |
| [贡献指南](docs/CONTRIBUTING.md)      | 开发环境、提交规范、Pull Request     |
| [安全说明](docs/SECURITY.md)          | 密钥处理、生产检查清单、隐私边界     |
| [更新记录](CHANGELOG.md)              | 版本与阶段变更                       |

## 项目结构

```text
apps/
  web/          Next.js + React 客户端（含本地演示驱动）
  api/          NestJS REST + Socket.IO 权威服务
  worker/       BullMQ AI、转写和事件持久化 Worker
packages/
  contracts/    前后端共享公共/私有类型
  game-core/    确定性规则引擎
  ai-gateway/   多供应商适配、结构化动作与费用保护
  database/     Prisma schema 与数据库边界
e2e/            Playwright 端到端测试
scripts/        Windows 启动器、密钥保护、smoke 脚本
docs/           使用、部署、架构、FAQ、贡献和安全文档
docs/screenshots/ 真实运行截图
imgs_ui/        已确认的桌面端 UI 原型与实现参考
```

## 技术栈

| 分类     | 技术                                                 |
| -------- | ---------------------------------------------------- |
| 前端     | Next.js 16、React 19、Tailwind CSS、Radix UI、Motion |
| 后端     | NestJS、REST、Socket.IO                              |
| 规则引擎 | 自定义确定性事件驱动 `packages/game-core`            |
| AI       | OpenAI-compatible 网关，DeepSeek、Kimi               |
| 数据     | PostgreSQL、Prisma、Redis                            |
| 对象存储 | S3/MinIO                                             |
| 测试     | Vitest、Playwright                                   |
| 部署     | Docker Compose、Caddy、GitHub Actions                |

## 部署

```bash
cp .env.example .env
# 编辑 .env，替换域名、数据库密码、管理密钥和模型 Key
docker compose config
docker compose up --build -d
curl -fsS https://your-domain.com/api/v1/health
```

详细部署步骤、环境变量表和上线检查项见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## 测试

```bash
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm audit --prod --audit-level moderate --registry=https://registry.npmjs.org/
pnpm test:e2e
```

GitHub Actions 会自动执行格式、类型、测试、构建、依赖审计、浏览器 E2E 和容器镜像构建。

## 许可证

仓库目前没有添加开源许可证，默认保留所有权利。可以下载学习；使用、修改和再分发前，
请先获得作者许可。

如果你喜欢这个项目，欢迎 Star、Fork，也欢迎提交 Issue 和 Pull Request。
