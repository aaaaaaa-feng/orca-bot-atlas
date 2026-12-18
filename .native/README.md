# Bot Atlas · 早期源码实验（不参与插件运行）

给 Orca 桌面端左侧的 **Bots** 加两级分组和会话提醒。默认关闭。开启后，原来的头像、会话行、搜索、聊天区、项目区与右侧任务区仍在原处。

**首版适配 Orca [v1.4.312](https://github.com/stablyai/orca/tree/9e391d93703592dabfb638e4a057bd48c2c52d3e)**。这是独立的源码扩展，需要在隔离的 Orca 开发副本中运行。已安装的 Orca 不会自动获得此功能。没有发布安装包，也无需给插件授权。

## 使用

1. 在主窗口 Bots 标题旁点击树形图标。点击「未分组」右侧的 **+** 创建业务。
2. 在业务的 **…** 菜单中创建账号。用 Bot 或群聊行的 **…** 选择目标分组或置顶。账号可移动到其他业务。重命名不会改变归属。删除业务时会一并移除下级分组，所有成员回到「未分组」。
3. 点箭头展开或折叠。点彩色数字打开该类最早的一条会话。灰色数字是成员数。关闭树形开关即可回到原生列表，保留本地布局。

| 提醒 | 如何出现与清除 |
| --- | --- |
| 琥珀色问号和细线 | 会话本身处于 Orca 的 `needs-you` 状态。打开会话不消除，等原生等待或阻塞状态解除。按会话最近活动时间从早到晚定位。 |
| 绿色对勾 | 原生 `turnDone` 标明新完成的一轮，且本机尚未确认该轮。按完成时间定位。收到该结果的原生已读确认后消除。 |
| 有更新 | 只有新出现的未读信号，缺少可靠的完成时间或已读判断。没有可靠信号时保持静默。 |

同一会话最多计一次，待答优先。展开时显示在会话旁，折叠后只在最近可见的折叠行汇总。Bot、旧会话、账号、业务和整个 Bots 区都能折叠。首次读取时仅保留当前待答，已有的历史完成不会触发绿色提醒。Atlas 不解析文本、问号或后台工作进度。

## 安装到独立源码副本

准备 Git、Node 24 和 Corepack。从全新目录运行以下命令。安装依赖、编译与测试需要网络和数 GB 可用空间。

```sh
git clone https://github.com/aaaaaaa-feng/orca-bot-atlas.git
cd orca-bot-atlas/.native
sh scripts/prepare.sh
sh scripts/check.sh
```

`prepare.sh` 仅在本项目的 `.lab/orca` 内浅检出指定上游提交，校验 SHA 后应用 [native.patch](native.patch) 并复制 [atlas](atlas)。它拒绝覆盖已有副本，使用上游锁文件、局部 pnpm 12.18.0 和 `--ignore-scripts`。保留独立 Git 元数据是为了让 Orca 构建正确识别官方技能的来源版本。

`check.sh` 检查基线与补丁，运行上游 Web 类型检查、8 个相关测试文件及 Electron Vite 的主进程、预加载和渲染器构建。它不会启动完整应用。

### macOS 界面验证

Apple silicon 上可单独运行以下检查。脚本通过校验过的 Electron 运行时，在隔离的隐藏窗口加载上游自带的 `BotSidebarEntry:normal` 组件夹具。它挂载真实的 `SidebarBotsSection`，只使用虚构数据。需要 curl 和 ditto。

```sh
(cd .lab/orca && node_modules/.bin/vite build --config config/vite.fixtures.config.ts)
node scripts/smoke.mjs
```

检查开关、窄栏标题、创建业务和账号、移动、计数、重载恢复、重命名、置顶、删除与禁用回退。默认退出时清理临时测试配置。设置 `ATLAS_QA=1` 可在忽略的 `.lab/profile-*` 内保留测试截图与运行时以便检查。

### 运行完整开发版

如需使用完整开发版，在独立测试系统或专用系统用户中按[上游开发说明](https://github.com/stablyai/orca/blob/9e391d93703592dabfb638e4a057bd48c2c52d3e/.github/CONTRIBUTING.md)准备 Bun 1.4.5、Python 3、C++ 工具链和相应平台依赖。此步骤会执行上游安装脚本、编译原生模块并启动应用。不要导入或复制日用配置。

```sh
cd .lab/orca
export PATH="$PWD/../bin:$PATH"
unset ORCA_DEV_SEED_PROFILE
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev --worktree-profile
```

完整应用启动和打包流程尚未实测。版本升级请先在新目录重新检查补丁与原生状态接口。不要直接修改已安装应用的资源。

## 实现和边界

- [插件清单](https://github.com/stablyai/orca/blob/9e391d93703592dabfb638e4a057bd48c2c52d3e/docs/reference/plugin-manifest.md)中 `sidebarCards` 仍为保留项，独立面板无法扩展现有 Bot 行。核查了[上游主线](https://github.com/stablyai/orca/tree/b750b139fa3370a3dfaab3f0a6fd718d8930ecb6)、[单层文件夹 PR #63931](https://github.com/stablyai/orca/pull/63931) 和[插件会话未读提案 #61582](https://github.com/stablyai/orca/issues/61582)。本项目未合入该 PR，未使用运行时注入。
- 沿用原生虚拟列表、筛选、键盘导航与搜索定位。分组模式使用保存的顺序和手动置顶，暂停拖动排序，移动走菜单。分组名称不进入原生搜索索引。弹出窗口保留原布局。
- 按主机和 Bot ID 区分同名项。共享身份用查看者账号、分享 ID 和 Bot ID，缺少账号时按主机隔离。会话用所属 Bot 和 Orca `chatId` 定位，走 `openBotHomeTab` 或 `openBotSession`。布局、分组名、身份键和各会话时间基线保存在当前渲染器的 localStorage（`orca.bot-atlas.v1` 前缀）。不保存会话文本、头像或预览，不跨设备同步。
- 只统计当前筛选可见 Bot 的原生 Home 和列出的打开会话。群聊可分组，成员房间、他人会话、自动化、关闭的标签和其他窗口接管的 Bot 不产生额外提醒。离线或旧主机可能缺少信号。首次开启会为每个可用 Bot 订阅原生会话树，之后复用缓存和按 Bot 分发的变更事件，不新增轮询定时器。
- [原生会话树](https://github.com/stablyai/orca/blob/9e391d93703592dabfb638e4a057bd48c2c52d3e/src/renderer/src/components/bots/use-bot-chat-tree.ts)按 `paneKey` 和完成时间比对本机确认值。完成表示一轮对话结束，无法判断内容是否为最终交付。原生已读可能包括手动标记，无法独立证明用户读完文字。Atlas 不主动写入已读。
- 自动化覆盖 40 个同名 Bot、200 条会话、共享与多主机身份、嵌套折叠、最早待答、精确跳转参数、已读隔离及恢复。测试替换了主机 RPC 与跳转出口，另跑原生导航回归测试。未连接真实账号、远程主机或现有会话，未验证真实端到端跳转、其他桌面平台或移动端。

## 恢复与许可

关闭开关会停止 Atlas 订阅并恢复原列表。完全卸载时退出开发副本，在确认没有需要保留的工作后移除该副本及其专用测试配置即可。只需撤销源码改动时可在项目根目录运行以下命令，保留原文件备份。不要对有其他修改的副本执行。

```sh
(cd .lab/orca && git apply --reverse --check ../../native.patch && git apply --reverse ../../native.patch)
mv .lab/orca/src/renderer/src/components/bots/atlas .lab/atlas-backup
```

[MIT](../LICENSE) · 本项目独立维护。补丁上下文和部分适配代码源自 [Orca](https://github.com/stablyai/orca)（© 2026 Lovecast Inc.）。上游源码、第三方依赖及素材各自的许可与署名继续适用。仓库不分发上游完整源码、应用包或个人数据。
