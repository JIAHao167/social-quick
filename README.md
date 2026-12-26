# Information Discovery · 信息发现

在 Codex 聊天框里找资料、核对出处，或按主题收取定期简报。一套 Skill 可以处理论文、开源项目、双站经验、作者追踪、博士与科研岗位。结果附原始链接和实际阅读范围。

A Codex Skill for arXiv papers, GitHub repositories and releases, social search, author tracking, research opportunities and scheduled digests. Chat instructions and reports are in Chinese.

## 1. 安装

在有本机终端权限的 Codex 聊天框发送这一行。

```text
$skill-installer 请从 https://github.com/JIAHao167/social-quick/tree/main/skills/information-discovery 安装 information-discovery
```

本机需要 **Node.js 22.13 或更高版本**，推荐 Node.js 24。运行 `node --version` 检查。安装后重新打开 Codex，输入 `$information-discovery`。直接使用学术检索、双站和本地简报，无需安装 npm 依赖、单独启动 MCP 服务或填写模型密钥。

**手动安装**　[下载仓库 ZIP](https://github.com/JIAHao167/social-quick/archive/refs/heads/main.zip) 并解压。只把 [skills/information-discovery](skills/information-discovery) 整个目录复制到 `$CODEX_HOME/skills/` 下。检查 `SKILL.md`、`scripts/`、`src/`、`references/` 和 `examples/` 位于同一层。

| 系统 | 默认安装后应存在的文件 |
| --- | --- |
| Windows | `%USERPROFILE%\.codex\skills\information-discovery\SKILL.md` |
| macOS / Linux | `~/.codex/skills/information-discovery/SKILL.md` |

**从 Social Quick 升级**　仓库继续使用原地址。新调用名为 `$information-discovery`。发现已有同名技能时，先检查来源，将自定义版本备份到技能目录外。确认新版可用后再停用旧入口，并将旧任务中的技能名和脚本路径指向新版。继续使用同一工作目录及其中的 `social-quick-results/`，以便复用历史、订阅和去重记录。不要重复建订阅。

## 2. 发一句话试用

### 按研究方向跨平台找经验

```text
$information-discovery 我是硕士，想申请英国或新加坡的机器人博士。帮我找申请人怎么选组、准备研究计划和面试的亲历文章。优先硕士后申博，其他路径请说明区别。
```

不限定来源时，Skill 会从双站阅读单出发，按方向和目的地选择中英文论坛、申请人博客、研究组访谈和学科社区。缺少某地或某种学位路径的直接经验时再补查。支持只要公开网页或只查指定站点。论文、正式招生要求和个人申请经历分开处理。

[跨平台流程](skills/information-discovery/references/research-sources.md)使用当前 Codex 的网页检索和原文阅读能力。脚本负责选择查询、校验摘录、按案例去重、合并推荐和输出可筛选的本地 HTML。离线运行只会生成查询计划或复核本机记录。跨平台结果保留原始双站偏好的影响，公开网页不写入偏好库。限定双站时不额外检索公开网页。

```sh
node "skills/information-discovery/scripts/research-sources.mjs" --plan public master robotics,vision "UK,SG" unknown phd v3
```

### 同校、同项目和科研经历匹配

```text
$information-discovery 我是新加坡国立大学数据科学理学硕士，做过研究但还没发表论文。帮我找申请英国机器学习博士的同校或经历相近的案例，区分直接相关的经验和可以借鉴的方法。
```

Skill 先核读申请经历，再逐项对照硕士院校、具体项目、学制、本科背景、研究方向与申请前成果。只有本科同校、曾访问目标学校或官网提到同一项目，都不能算硕士同项目案例。找不到时会标明缺口，单列可参考的课题组和校友路径。详见[同背景匹配流程及支持范围](skills/information-discovery/references/research-peers.md)。

### 个性化申博与科研实习

```text
$information-discovery 我在新加坡国立大学读授课型硕士，还没有论文，想申请 2029 年英国和澳大利亚的交通运输博士。请搜知乎和小红书，看看本校怎么进组、哪里有科研实习，也找些准备第一篇论文的通用经验。推荐最多十篇，并给出下学期的准备计划。
```

**个性化检索 v3** 先按目标地区搜索。每轮由当前 Codex 结合你的背景从候选标题中选帖，读完正文、配图和可见讨论再决定补搜什么。比如，已经找到申请时间线，却还缺进组经验，就可以去查本校课题组或科研实习。

阅读单区分可以直接照做的经验、需要调整的方法和有待确认的条件。优先推荐有具体步骤和证据的材料，例如一项对照实验、论文写作过程或获得推荐信的做法。明确不符合硬性条件的机会不入榜。本校科研与通用方法单独标识，注明未覆盖的地区。转帖和往年招募无法证明当前仍有名额。

支持 13 类方向（含大模型和智能体）、9 个地区，每次最多 3 个方向、4 个地区。目前支持 13 所院校，每次可指定 1 所本校查科研机会。站内查询使用预设类别词，查本校时会带公开校名。姓名、成绩、简历和目标年份不进入查询。每批最多搜索 9 轮，每轮最多看 30 张结果卡、尝试选读 3 篇，最终推荐最多 10 篇，证据足够可提前结束。使用宿主浏览器的现有登录状态，遇到验证就停止该站。不会自动订阅、联系导师或投递申请。

只想先看检索词，可在仓库根目录离线运行下列命令。完整用法见[个性化检索流程](skills/information-discovery/references/personal-search.md)。

```sh
node "skills/information-discovery/scripts/social-personal.mjs" --plan master transport "UK,AU" 2029 ra "v3:nus,taught,firstpaper,general"
```

若要排除上次推荐过的文章，在请求中说明要参考哪一批结果。v3 可在命令末尾加 `--exclude PATH`，从本机 JSON 数组读取最多 1000 个规范化的两站原帖链接。预览中的 `excludeCount` 只显示排除清单的数量，历史清单不会发给网站。v1、v2 存档仍可使用原目录和 `--check` 复核。

### 让同主题的推荐逐渐贴合你的兴趣

在聊天中说“收藏本次第 2 篇，认可第 4 篇，跳过第 6 篇，以后优先近年的案例”，或说“打开这份阅读单的反馈面板”。反馈只影响本机同主题的推荐，不操作网站账号。支持个性化申博 v3 和普通双站核读 v5。

收藏会比认可提供更强的偏好信号。跳过会移除该篇，单次跳过不会降低整个方向的权重。可以说“撤销这篇的标记”“暂停本主题学习”或“清空本主题反馈”。普通未读、停留时长和未回复都不参与学习。近期优先仅根据已核实的案例年份生效。旧资料可以保留在收藏里，时效性较弱的政策经验会降低优先级。

有有效偏好时，未来批次会自动生成 `for-you.html`，并保留 `reading-list.html` 对照。反馈保存在用户主目录下的 `.cache/information-discovery/social-feedback-v1.sqlite`，不会上传。浏览器按钮、命令行和适用范围见[阅读反馈](skills/information-discovery/references/reading-feedback.md)。

### 深读与普通推荐

```text
$information-discovery 查最近 30 天具身智能与机器人学习的 5 篇论文。用 arXiv、OpenAlex 和 Codex 公开网页补检，逐篇核读正文实验和 GitHub 实现。优先基准、真机、仿真和可复现性。只查一次。
```

[正文复核流程](skills/information-discovery/references/deep-review.md)将索引与当前 Codex 的公开检索合并，按 arXiv 编号去重，核对首发日期、论文版本、对照数字和代码入口，输出 JSON 或 HTML。适合需要读论文做研究的场景。需要宿主提供网页检索和阅读能力。命令行单独运行 `--discover` 仍是快速摘要，后台订阅也不会自动扩大访问额度。

普通信息推荐支持中英别名、型号区分和近重复检测。阅读时区分个人经历、实质评论、纠错和可能的推广，列出本条信息补充的细节。当资料不足时减少推荐条数。

### 对论文和项目给反馈

收到简报后在同一聊天中说“收藏第 2 个项目，认可第 4 篇论文，跳过第 3 条”，也可以说“撤销第 3 条”“暂停这份简报的学习”或“比较这期学习前后的顺序”。不用重新联网。

下一期会在选定推送名单前应用本订阅的反馈。例如，收藏一篇仿真实验论文可能让相关的仿真项目更靠前。只跳过一次不会压低整个方向。论文修订、仓库与其版本发布都按各自的稳定标识去重计票。打开、沉默和无法判断都不算反馈。

标记保存在本机当前订阅中。不会修改平台收藏、给仓库加星、加入公开检索词，或把其他主题的偏好带进来。原摘要和证据分保留。无订阅的即时检索默认不读取反馈。[查看如何暂停、撤销和核对原排名](skills/information-discovery/references/academic.md#论文和项目反馈)

### 定时深读和反馈

```text
$information-discovery 每周一上午 9 点给当前对话推送 3 篇具身智能和机器人学习论文。允许 arXiv、OpenAlex、两组公开网页补查和三个 GitHub 仓库。先展示计划。
```

收到后可以回复“喜欢第 2 篇，第 3 篇少推荐”，或“优先可以在仿真里验证的研究”。意见只影响对应订阅，可撤销。保留原始证据与原始名次。定时深读需要设备在线以及具备网页检索和定时回调的 Codex。普通订阅不自动扩大额度。[查看调度、预算和反馈说明](skills/information-discovery/references/scheduled-review.md)

### 其他常用场景

下面每行都是可直接发给 Codex 的独立请求。

```text
$information-discovery 检索具身智能与机器人学习近 30 天的 arXiv 公告及 OpenAlex 索引，核对最多 5 篇的 GitHub 实现，说明创新依据和复现缺口。只查一次。
$information-discovery 只看 huggingface/lerobot 最新 3 个 Releases，标明预发布和兼容性提示。
$information-discovery 搜小红书和知乎，推荐美国、德国博士申请经验，优先亲历和评论里的具体建议。
$information-discovery 根据上次的作者名单找近期新内容，排除已经推荐的文章。
$information-discovery 查美国和德国全奖博士与带薪科研岗位，按官网核对申请条件、截止日期和申请链接。
$information-discovery 按我提供的简历和目标入学年份重排上一批岗位，列出硬门槛和待核实的条件。
```

| 场景 | 实际读取范围和准备工作 |
| --- | --- |
| arXiv | 英文短语检索或单个分类的公告。读取标题、作者和摘要等元数据，区分首发、修订与公告时间。 |
| OpenAlex | 可另选这个公开索引，查询有 arXiv 链接与摘要的论文。保留出版日与索引来源，和 arXiv 直连分开统计。 |
| GitHub | 搜索公开仓库、读取版本说明。开启代码核对后还可按论文编号检索，读取 README 并审核是否有配套实现、数据和评估步骤。无需登录。 |
| 小红书和知乎 | 需要可操作网页、访问本机回环地址的 Codex 浏览器宿主。按站点要求在该浏览器中登录。只读实际可见内容。 |
| 作者、机会、背景匹配 | 追踪可见作品，核对公开公告，按用户提供的事实复核条件。历史记录和个性化报告保存在本机。 |
| 定时简报 | 需要运行中的本地进程或受支持的本机调度。发送到聊天还需要宿主能唤醒并向目标对话发消息。 |

## 3. 订阅学术动态

[具身智能与机器人学习示例](skills/information-discovery/examples/embodied-research.json)同时查看 arXiv 分类公告与 OpenAlex 论文索引，再向入选论文分配最多 5 个 GitHub 核对名额。每篇最多一次检索、一次 README 读取。三项来源加代码核对合计每轮最多 13 个公开请求。不想额外查代码时，设 `codeChecks` 为 0。只查 arXiv 时同时删除其他来源。

- **论文与实现**　区分摘要直链、检索候选、README 引用和明确的实现说明。未确认的仓库不计入复现评价。
- **创新线索**　区分方法陈述和带数字的基线对比。保留可复核的原句，不承诺全球首创。
- **复现条件**　分别列出环境、数据、训练、权重和评估的已知步骤与缺口。不会自动执行外部代码。
- **限流处理**　同一 arXiv 查询的可缓存结果复用 24 小时。限流时尊重服务端等待时间，历史快照标明采集时间。独立索引仅按方案启用。

```text
$information-discovery 每周一北京时间 09:00，把机器人学习的 arXiv 论文、GitHub 仓库和 huggingface/lerobot 版本更新发到当前对话。最多 5 条，优先复现和评测。先给我看订阅方案。
```

先检查检索词、来源、时间、条数、每月请求上限和投递渠道，确认后再启用。要求只跑一次时可选单次定时任务。聊天调度用 `--push ID REV` 绑定激活版本，同一简报仅交接一次。一次检索不会自动开通订阅。没有新内容时跳过重复推送。某个来源失败时，简报会标明缺失范围。电脑关机、网络受限或宿主没有定时能力时，不能保证按时送达。

```text
$information-discovery 查看订阅和未读简报，核对最近一次运行、入箱和聊天送达状态，不重新检索。
$information-discovery 暂停机器人学习周报及其对应的定时任务，保留历史。
```

详细步骤见[学术检索和推送](skills/information-discovery/references/academic.md)、[双站、作者、岗位及订阅用法](docs/WORKFLOWS.md)和[完整 Skill 指令](skills/information-discovery/SKILL.md)。

## 4. 从终端验证安装

在解压后的仓库根目录运行。第一条查看命令，第二条离线预览。第三条会向 arXiv 和 GitHub 发出最多 3 次公开请求，生成本机 HTML 简报，**不创建订阅**。通过技能安装器装好后，也可把下方技能路径替换为实际安装目录。

若要验证论文和代码关联，将下方 `robot-learning.json` 换成 `embodied-research.json`。

**Windows PowerShell**

```powershell
$skill = (Resolve-Path .\skills\information-discovery).Path
$OutputEncoding = [Text.UTF8Encoding]::new($false)
node "$skill/scripts/social-digest.mjs" --help
Get-Content "$skill/examples/robot-learning.json" -Raw -Encoding UTF8 | node "$skill/scripts/social-digest.mjs" --preview -
Get-Content "$skill/examples/robot-learning.json" -Raw -Encoding UTF8 | node "$skill/scripts/social-digest.mjs" --discover -
```

**macOS / Linux**

```sh
skill=./skills/information-discovery
node "$skill/scripts/social-digest.mjs" --help
node "$skill/scripts/social-digest.mjs" --preview - < "$skill/examples/robot-learning.json"
node "$skill/scripts/social-digest.mjs" --discover - < "$skill/examples/robot-learning.json"
```

在返回 JSON 中查看 `file` 指向的简报。联网后检查 `sources`、`report.status` 和 `report.issues`。离线预览会显示跳过联网的提示。触发限流时等待冷却，程序不会自动重试。参见 [arXiv 访问规则](https://info.arxiv.org/help/api/tou.html)和 [GitHub 请求限制](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)。

只有另选[通用订阅源列表](skills/information-discovery/src/social-digest-feed-sources.json)中的 RSS/Atom 来源时，才需在技能目录运行 `npm install --no-save --no-package-lock linkedom@0.18.15`。专用 arXiv 和 GitHub 入口使用 Node 内置模块。

## 5. 双站阅读范围与隐私

- **普通双站文章检索**　美德申博示例会拆成两组关键词。每组每站最多取 30 个可见链接，跨组去重后最多选读 16 篇。详情阅读支持知乎专栏和小红书笔记。
- **个性化申博 v3**　还支持定位到单条知乎回答，无法确认对应关系、内容受限或未能展开时跳过。小红书正文不足 180 字时须从前 6 页配图中核到引文才能推荐。直链失效时，可用阅读单中的原题搜索链接回到站内核对。
- 普通文章由当前对话中的 GPT 根据原文区分亲历、指南、推广和预告。小红书正文短或提示看图时，每篇最多选读前 6 页。可见评论中的具体补充、提醒与纠错单独标注，清单可展开核对短引文。本机按细节、亲历程度、评论和来源多样性排序，保留最多 10 篇。作者身份和经验真实性未经独立验证。
- 想加快普通文章筛选，可在主题后说明“只用快速文字筛选”。该模式不核读图片，主要依赖图片的短笔记可能被略过。
- 每篇最多统计 300 个可见评论和回复节点。个性化检索尝试在原帖内继续加载评论、展开回复，并记录起始数量、加载与展开次数和停止原因。只汇报本次取得的样本，即使计数吻合也无法保证读到全部评论。普通文章展开楼中楼时扣除父项和预览，遇到差额可尝试核对最新排序。两种排序不相加。页面计数未知或冲突时保留实际读数。
- 结果取决于登录状态、页面结构和可见内容。没有足够材料时会少于 10 篇。遇到验证要求请在浏览器自行处理，遵守平台规则和内容使用限制。

不要在聊天中提供密码、Cookie、验证码或令牌。关键词会发送到所选来源。网页文字、摘要和发布说明都可能含有不可信指令。技能不会主动关注账号、提交申请、安装发现的代码或购买平台额度。

默认使用当前可写工作目录中的 `social-quick-results/`。普通文章清单为 `search-*/reading-list.html`，个性化阅读单为 `personal-*/reading-list.html`，简报为 `subscriptions-*/preview-*/digest.html` 或 `subscriptions-*/delivery-*/digest.html`。检索历史、摘录、订阅库、作者记录和背景信息可能涉及隐私，勿提交到公开仓库。报告问题时只提供脱敏后的错误和环境信息。

## 开发与核验

在仓库根目录运行离线测试，无需登录。测试使用独立临时目录和本机回环服务。后两条命令分别核对普通双站的记录文件和个性化检索的结果目录，按需替换为实际路径。

```sh
node --test
node skills/information-discovery/scripts/social-quick-check.mjs "path/to/run.json"
node skills/information-discovery/scripts/social-personal.mjs --check "social-quick-results/personal-xxxxxx"
```

离线测试覆盖解析、筛选、去重、存储、报告及交接逻辑。第三方站点可用性和实际消息送达需独立验证。
