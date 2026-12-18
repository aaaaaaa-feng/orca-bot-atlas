# Bot Atlas · Orca 插件

在 macOS 上从 Orca **底部状态栏左侧的 Bots** 打开分组菜单，按业务 → 账号 → Bot → 会话逐级选择。插件使用 Orca 标准安装流程，无需编译或替换 Orca，不添加侧边面板。适配 Orca 桌面版 1.4.312，要求应用位于 `/Applications/Orca.app`。其他版本尚未实测。

**原有左侧 Bots 列表保持原样。** [官方插件清单](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md) 允许状态栏按钮、命令和事件，尚未开放原生 Bots 行。左栏原位分组是[独立的上游草稿 PR](https://github.com/stablyai/orca/pull/72941)，安装插件不会应用这份改动。

## 安装

1. 在 Orca 插件页选择 **Add plugin → From a Git URL…**（添加插件 → 从 Git 地址）。填入下面的地址，选择 `main`。
2. 核对来源为 `aaaaaaa-feng/orca-bot-atlas`、名称为 **Bot Atlas**。阅读下方的权限说明，确认信任后再安装并启用。通常无需重启。
3. 点击状态栏 **Bots** 开始本次索引。也可以在命令面板搜索 **Bot Atlas**。首次读取会依次获取本机各 Bot 的可访问会话，数量较多时请等「同步中…」结束。

```text
https://github.com/aaaaaaa-feng/orca-bot-atlas.git
```

命令行也可以运行 `orca plugin install aaaaaaa-feng/orca-bot-atlas@main --json`。出现 `approval_required` 表示正在等待授权。先检查来源、文件和能力，再决定是否运行 Orca 返回的确认命令。不要直接从含有临时开发文件的工作目录安装。

## 使用

- 选择「新建业务」，在业务菜单中「新建账号」，从「未分组」找到 Bot，选择「移动到」。可以只分到业务，也可以放进账号。重命名、置顶和移动都在相应的子菜单里。删除业务会同时删除下级分组，成员回到未分组，原 Bot 和会话保留。
- 从菜单选择会话即可跳转。状态栏的 **待答** 和 **有更新** 数字分别打开最早的一条。菜单的上级数字是同一批会话的分组小计，每个会话只属于一种提醒。
- **🟠 待答** 取自 Orca 报告的 `waiting` / `blocked`。打开不消除，观察到状态解除才更新。列表暂缺该会话时会保留最后一次状态，手动刷新可重新核对会话清单。
- **● 有更新** 只记录本次跟踪中观察到从其他状态转到 `done` 的会话。首次读取的已完成历史静默。公开接口无法确认结果是否被阅读，也不能保证完成即交付成功，所以使用中性提示。查看后在该 Bot 菜单点「手动标为已看」，只清除插件提示。
- 新建、关闭或重命名 Bot 和会话后，点「刷新 Bot 和会话」。平时只响应状态变化，合并短时间内的事件，不定时轮询。短暂状态可能漏掉。暂停跟踪或退出 Orca 会丢弃本次索引与提醒，下次点击重新建立基线。分组和置顶保留。
- 在插件页禁用或卸载 Bot Atlas 即可移除入口。不需要恢复应用文件。

## 权限与范围

这是运行 Node 代码的 `trusted-worker`。**它具有当前用户的系统权限**，请先审阅 [worker](plugin/main.mjs)、[CLI 调用](plugin/cli.mjs) 和 [macOS 菜单](plugin/macos.mjs)。清单声明 `storage:own` 与 `agent:read`，用于插件私有存储和状态事件。无需辅助功能授权。菜单通过系统自带的 `osascript` 调用 AppKit，界面文字通过标准输入传入。代码不控制其他应用，不使用注入或私有接口。

首次点击后通过 Orca 公共 CLI 读取 `bot list`、`bot chats --bot <id>` 和 `agent list`。本机名单可能附带配对服务器条目，插件跳过这些条目。只匹配本机可访问、身份明确的 Bot 会话，不按名称合并或猜测共享身份。暂不支持远端与跨主机汇总。状态仅覆盖两个会话列表能按 ID 匹配的部分。无法读取某个 Bot 或列表截断时会提示「部分」。

CLI 结果可能包含其他工作区的状态、对话片段及标题。插件不使用正文判断状态，不记录日志或向外部服务上传数据。标题及会话状态仅用于内存索引。私有存储只保留分组、Bot ID、归属及置顶。明确点击跳转时才调用 `bot chats open <chat-id> --bot <id> --focus`，Orca 自身会按正常打开会话的规则处理焦点与已读。

## 验证

在干净的仓库副本中运行以下命令。测试用 Orca 官方 `mountWorker`、模拟的 CLI 输出和 macOS AppKit 菜单，不会访问当前 Bot。测试会运行本机代码，阅读后再执行。

```sh
orca plugin validate . --json
orca plugin inspect . --json
orca plugin test . --json
orca plugin check . --json
```

覆盖 40 个虚构 Bot、200 个会话、同名与身份冲突、两级分组、保存与恢复、最早待答跳转、手动清除、暂停，以及 macOS 原生菜单选中指定会话。未在真实账号上安装或验证端到端跳转，未测试 Windows、Linux 或非默认安装路径。

[MIT 许可](LICENSE)。[早期源码实验](.native/README.md) 仅作归档，保留上游署名。插件入口不加载该目录。
