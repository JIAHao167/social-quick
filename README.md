# Social Quick · 双站速读

在 Codex 里输入一个主题，搜索小红书笔记和知乎专栏，得到最多 10 篇带原文链接、阅读提示和评论覆盖情况的推荐。

A browser-assisted Codex Skill for ranking Xiaohongshu notes and Zhihu articles. Chinese interface. Requires an active browser-enabled Codex session and Node.js 22 or newer.

## 安装

在有浏览器工具和本地终端的 Codex 中发送下面这句话。

```text
$skill-installer 请从 https://github.com/JIAHao167/social-quick/tree/main/skills/social-quick 安装 social-quick
```

安装后在下一轮输入 `$social-quick`。如列表尚未刷新，重新打开 Codex。也可以下载仓库，将 [skills/social-quick](skills/social-quick) 文件夹复制到 `$CODEX_HOME/skills/`，默认位置为 `~/.codex/skills/social-quick/`。已装同名技能时请先检查版本，避免覆盖自己的修改。

本机需要 Node.js 22 或更高版本，开发测试使用 Node.js 24。不需要 npm 依赖、单独的 MCP 服务或第三方模型密钥。

## 使用

```text
$social-quick 美国、德国博士申请经验
```

```text
$social-quick 人体工学椅长期使用体验
```

第一次使用时，在 Codex 实际使用的浏览器中完成必要的登录。请勿在聊天中粘贴密码、Cookie 或验证码。技能需要能创建标签页并操作页面的宿主，普通终端单独启动脚本只会等待浏览器。

**输出**保存在当前工作目录的 `social-quick-results/search-*/`。先打开 `reading-list.html` 查看原文、阅读提示和可见讨论量。运行记录 `run.json` 及同目录的步骤文件用于复核，请保留在本机。

## 筛选范围

- 默认查询两个平台。美德申博示例会拆成两组关键词。每组每站最多取 30 个可见链接，跨组去重后最多选读 16 篇。知乎回答可出现在搜索结果中，详情阅读仅支持专栏文章和小红书笔记。
- 根据标题匹配、正文特征、个人经验、讨论信号及来源多样性选出至多 10 篇。排序是规则筛选，尤其针对申博经验做过适配。不会逐图识别、独立验证作者或判断申请成功率。
- 每篇最多统计 300 个可见评论和回复节点。展开楼中楼时扣除父项和预览，遇到差额可尝试核对最新排序。两种排序不相加。页面计数未知或冲突时保留实际读数。
- 结果取决于登录状态、页面结构和可见内容。没有足够材料时会少于 10 篇。遇到验证要求请在浏览器自行处理，遵守平台规则和内容使用限制。

## 隐私和排错

搜索词会发送到所选网站。浏览器工具会在当前会话内处理可见网页。程序仅监听临时本机回环地址，完成后退出，等待超时为 30 分钟。运行记录包含关键词、标题、链接、计数和时间等信息。请勿将结果目录提交到公共仓库。此工具不执行关注、评论、付费搜索或后台订阅。

若脚本一直等待，检查 Codex 是否能打开本机任务页且浏览器支持标签页及 Playwright 操作。若某站结果为空，请先检查登录状态和页面是否正常显示。反馈问题时请只提供脱敏后的错误和环境信息。

## 开发与核验

从仓库根目录运行离线测试，无需登录网站。

```sh
node --test
```

核对一次已完成的任务时，请替换下方的示例路径，保留对应的步骤文件。

```sh
node skills/social-quick/scripts/social-quick-check.mjs "path/to/run.json"
```

离线核验检查来源绑定、回执与排序一致性，不能证明网页当前仍然可读。详细的宿主操作见 [SKILL.md](skills/social-quick/SKILL.md)。
