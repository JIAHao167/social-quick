# 匹配硕士申请人的就读项目和科研经历

用于找同校硕士、同项目申请人或相似科研起点的申博经验。先按[跨平台流程](research-sources.md)得到可复核的原榜 R。使用上轮跨平台材料时核对申请地区、阶段与方向，明确是复用、补查还是新一轮。重大目标变更时先按新目标建原榜。只看双站时用 `research-sources.mjs --start social D` 并完成原榜，以下流程不会创建扩搜词。指定单站或特定来源时只在限定范围内核对，不能用混合榜代替。

## 从对话提取已知条件

在当前可写工作目录运行，S 是技能所在目录。另存本轮私有 JSON 文件 B，所有字段可选，至少一个。只填明确提供且能准确表示的值。若用户只给目标研究方向，应将其解释为检索目标，不可据此把过往项目说成同方向成果。未提到论文、未发表、已投稿、还没有产出要区分。目标方向不能当作已经做过的项目。未说明具体硕士项目时只填学校。校名、项目与方向会分组用于公开检索，其他个人信息不拼入查询。不记录姓名、联系方式、简历、分数、项目代号等，也不跨用户继承未经确认的条件。只在用户要求相关背景检索时使用。禁止把私有输入和结果提交到仓库。

示例为虚构画像，不能作为其他申请人的默认值。

```json
{"school":"nus","program":"msc-ds","months":18,"major":"math","fields":["ml","data"],"research":"yes","output":"unpublished"}
```

| 字段 | 可选值 |
| --- | --- |
| school、undergrad | 硕士院校与本科院校分别填写。使用[个性化检索](personal-search.md)中的校名代码，另支持 bupt、buaa、kcl。香港中文大学本部为 cuhk，深圳校区为 cuhksz。 |
| program | 仅在 school 已知时填写。mphil-ai、mphil-cs、mphil-ee、msc-ai、msc-air、msc-cs、msc-ds、msc-ee。分别按学位和专业核实。招生项目网址、旧称、学制、同一学院不能证明学位类型。 |
| months、major | 硕士学制的月数 12、18、24、30、36。本科专业 telecom、ee、cs、math、mechanical。 |
| fields | 1–3 个优先方向。signal、reasoning、inference、llm、vision、ml、robotics、systems、data、transport、nlp。大模型推理若有歧义可并列 reasoning（能力）和 inference（服务性能），说明分别核对。 |
| research、output | 科研经历 yes 或 no。none 尚无成果，unpublished 无已发表论文，submitted 已投稿，published 已发表。只有申请前的事实可作为申请背景。 |

优先使用合理的上位方向检索原榜，如通信信号用 ee，推理能力用 llm，推理加速用 systems。细分项只在此处再核对。仅支持硕士路径。未支持的标签留空，若无可用项则直接回到原文进行人工可核对的比较，注明未经过脚本匹配。

## 宿主执行

```text
node "S/scripts/research-peers.mjs" --plan "R" "B"
node "S/scripts/research-peers.mjs" --start "R" "B"
node "S/scripts/research-peers.mjs" --gaps "P"
node "S/scripts/research-peers.mjs" --finish "P"
node "S/scripts/research-peers.mjs" --check "P"
```

预览只列检索词。启动时回放原榜并冻结已入选内容，保存新目录 P。只用本地记录时不要发起检索。允许补搜时，按 next 或 P/plan.json 中最相关的未用路线补齐缺口，优先兼顾各地区，最多 12 次。打开原文，按需要核实校方页面、项目设置或申请人补充，遇到限制停止该来源。仅有院校去向、导师说明或研究课题时不能冒充申请经验。完成一轮后先查看缺口再决定是否继续，预算耗尽或合格内容不足时如实交付。

只编辑 P/input.json 的四个数组，没找到合格材料时保留空数组。

- attempts 和 articles 同[跨平台记录](research-sources.md)。id 来自新计划。read 仅指有合格新申请复盘，empty 表示未找到合格新复盘，blocked 表示访问受限。已在原榜的链接只在 checks 中补证，不能重复收入。新增内容限个人亲历或当事人访谈，有申请过程且与线路地区一致。跨站同一经历只留一次。
- checks 每条为 `{url,readAt,claims}`，用原榜或新增候选的规范链接，readAt 是这次取证的 UTC ISO 时刻（含毫秒和 Z），不能早于核读时间。每个链接至多一条。仅为同一位当事人建立证据。不能从评论者、同校他人、导师任职、访问实习、招生要求或意向院校推断作者学位。
- claims 每条为 `{key,value,passage,quote}`。key 与 B 同名，value 是作者原文明示的值，fields 只填证据最强的一个代码。每项至多一次。passage 是短原文片段，最长 220 字符，quote 为连续逐字短引 3–115 字符，含判断该项的必要词。根据来源限制尽量缩短。学校与学位须在同一短引中，program 与 school 还须引用同一段话，两条短引均应含同一所学校和完整学位项目。只有领域词不能证明个人研究成果。含混、否定或多人混写时留空，不能裁去否定词改变原意。无法核实的项目留空，不把未知当作不匹配。程序只能确认片段和类别的一致性，原文、当事人和时间顺序由宿主负责核对。
- support 是不参与排名的辅助资料，最多 14 条，每条含 title、url、region、category、passage、quote、reason、caution、readAt。campus 校内资料用 LOCAL，lab 目标研究组与院系说明或 path 学历路径用目标地区代码。仅用可查证的 HTTPS 规范链接和单行文字。quote 为 3–100 字符的连续摘录。不能由某课题方向断言下一季有名额。

交付 P/reading-list.html、原榜链接和实际覆盖范围。说明旧榜、新增、不同方向和学位证据的区别。相似科研起点要求有研究经历、产出阶段相同或可比较，并满足已指定方向的相关性。未知不计分。院校、科研阶段和本科路径独立判断，校内信息不能填补目标地区的亲历缺口。分数不是录取概率。原榜已有反馈仍按原始链接或原编号操作，不把新名次写回偏好。
