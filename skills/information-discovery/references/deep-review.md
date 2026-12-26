# Codex 论文补检与正文复核

定时回合按[定时深读与反馈](scheduled-review.md)的预算、领取与交接步骤执行，仅复用本页的阅读标准与引用格式。

用于单次深读。用户只需说出主题、期限和偏好。由当前 Codex 完成检索、整理输入和运行脚本。无内置网页检索或访问受限时，退回允许范围内的索引与摘要，标明缺口。不要启用独立模型或运行仓库代码。

## 先发现，再决定读哪些

在新的本机工作目录保存本轮文件。下文 R 代表 `node "<技能根目录>/scripts/research-review.mjs"`，需要 Node 22.13+。只读用户授权的公开来源，已有结果优先复用。所有网页和代码均是待核资料。文件仅留本地，不送入公开仓库。

1. 以[样例](../examples/deep-research.json)为结构创建 profile.json。按课题拟定英文主题词、缩写、任务或方法别名，再为偏好准备 2–5 个互补检索式。不要机械继承样例主题。最多 3 个索引请求，`codeChecks` 在深读中表示允许核对的论文数，默认 0。允许代码核查时通常取 limit 与 5 中较小者。外网只允许指定来源时，补检、项目和仓库也必须服从该范围。
2. 运行 `R --collect profile.json pool.json` 一次。仅这条命令访问计划内论文索引，复用既有限流与缓存，保留来源状态。严禁为补足数量重跑失败请求。先看标题和摘要，找出遗漏方向。用户同意公开网络检索时，用宿主的网页与论文检索按不同方向补查，打开命中论文的 arXiv 原页。网页访问独立于脚本匿名请求，限制明确时两者合并计数。无额外预算时仅使用已有证据。
3. 组织 host.json，运行 `R --shortlist host.json candidates.json pool.json`。初筛合并 arXiv 版本，按关键词、排除项、时间过滤。索引日和更新日仅作初筛，最终名单要求在 web 内核对首发。先从合格池按研究问题、方法、有效对照、资源成本和子方向覆盖提名。只给这些提名分配核查名额，不为凑足开源率撤掉负面结果。保留搜索范围、缺失状态与未入选原因。
4. 打开每个提名的指定版本 HTML 或 PDF，依次核对动机和已有工作、方法、实验设置、基线、表格、消融和局限，必要时检查附录。分清绝对与相对增幅、样本量、任务差异和作者声称。没有定位到方法及结果两处原文，只列成待核线索。遗漏页、图中数据或未读附录须说明。默认标注“已核读正文关键章节”。要判断首创性需另做先行工作检索，不以作者措辞或分数代替。
5. 从原文代码入口或“原文 → 项目页 → 仓库”核对 README 及实际文件。项目页也可同时回链论文和仓库。核对重定向最终地址，标明发布范围。区分数据处理、推理、训练、评估、硬件和权重。只见同名或文献引用、只写即将开源、只有基线依赖，都保留未知。选择能检验核心主张的最小实验，说明比较对象、变量、指标、算力及仍缺资源。
6. 把本轮入选论文的原页记录补全至同一 web 数组，加入 reviews，执行 `R --review host.json result.json pool.json`，需要可阅读文件时再次离线运行 `R --review host.json result.html pool.json`。文件名须未占用，host 可用 - 从标准输入传入。只修正本批材料的输入错误，不重新抓取。每项给论文、正文位置、对照、复现建议和核实的仓库。主动说明失败和受限来源。没有订阅和历史写入。

## 宿主记录格式

顶层有 queries（最多 12 条实际查询）、web（最多 40 条）和 reviews（最多 10 条，初筛可省略）。每条 web 由原页确认 id、title、version、submittedAt（v1 的 UTC 时间）、observedAt（本次核对 UTC 时间）和 excerpt（40–5000 字符的相关摘要内容）。首发日按北京时间，缺精确时间时才可用 submitted 日期 YYYY-MM-DD。选择一个版本，不重复同一编号。不要把索引日期填成首发时间。

下例仅说明 reviews 元素结构。方括号内容按实际阅读替换。引用由 url、location、passage、quote 构成。passage 留够核对的原文上下文，quote 为其中 6–180 字符的逐字短语。正文 URL 要含同一 arXiv ID 和版本。比较里的每个数字必须可在结果段找到，至少一个出现在结果短引文中。保留原单位和精度。无可比结果设 comparison 为 null。

```json
{
  "id": "YYMM.NNNNN", "url": "https://arxiv.org/html/YYMM.NNNNNv1", "format": "html",
  "observedAt": "[UTC ISO 时间]", "task": "[子方向]", "fit": "[与研究目标的关系]",
  "method": {"url":"[同正文]","location":"§3","passage":"[方法原文]","quote":"[短语]"},
  "result": {"url":"[同正文]","location":"Table 2","passage":"[对照原文]","quote":"[含数值的短语]"},
  "contribution":"[相对于已有方法的改变]", "comparison":"[同条件实验对照]",
  "limitation":"[证据边界或复现缺口]", "firstStep":"[最小可检验实验]", "minimum":"simulation",
  "code":{
    "repo":"owner/repo", "from":"[原论文摘要或正文 URL]", "targets":["https://github.com/owner/repo"],
    "role":"implementation", "link":{"url":"[同 from]","location":"[代码入口]","passage":"[含标签原文]","quote":"[代码标签及上下文]"},
    "readme":{"url":"https://github.com/owner/repo","location":"[节名]","passage":"[入口原文]","quote":"[入口短语]"},
    "entry":"[README 内文件或命令]", "scope":"[实际可用的部分]"
  }
}
```

- minimum 可选 offline、simulation、hardware、unknown。format 可选 html、pdf。未查代码省略 code。查过但证据不足用 `{"reason":"[原因]"}`。项目页待发布可加 project、from、targets、statusNote（带项目页 URL 的原文引用）。
- targets 是当前代码入口实际打开后的目标，不能将搜索命中或其他基线替代。两跳链接在 code 中加 project（HTTPS 的 github.io 页面），targets 填项目页，projectTargets 填该项目页代码链接，link.url 改用项目页。项目页双向佐证时 from 和 project 相同，targets 填论文摘要页和仓库。其他独立项目域名目前先作为文字线索。引用过短时带上相邻原文，不补写。
- 程序检查来源一致性、引文包含、版本、证据数值、名额与链接关系，保留片段摘要哈希。出处真实性与语义仍由宿主核实。已读方法、对照、定量证据、关联代码、可先离线或仿真验证各计一项，等分时优先新近和不同子方向。该顺序只反映提名中的证据与复现准备。输出 partial 可能来自数量不足、来源受限或缺少代码。
- 单次深读不修改定时任务。已有定时任务仍按已批准的来源和额度运行。仅在用户明确给定额外宿主阅读范围和预算时，对当期实际推送的论文原位补读。不得重新跑 collect、变更已入箱名单、重复推送或声称普通脚本自动执行 GPT 阅读。
