# 公开新闻元数据与静态快照

本候选通过独立的只读 CLI 验证公开订阅。本机与线上发布配置均读取已核准的 edition.json，构建不访问订阅。登录用户可以在本机版和在线版的本地模拟环境中查看相同的标题索引。分类、近七天数量和提示均按规则计算，未启用 AI 摘要。没有定时采集、生产迁移、自动提交或发布。

## 来源与使用条件

| 来源 | 订阅依据 | 处理范围 |
| --- | --- | --- |
| NIST | [官方 RSS](https://www.nist.gov/pao/nist-rss-feeds) · [版权说明](https://www.nist.gov/copyrights-disclaimers) | 美国机构新闻。仅匹配 AI 主题的公开标题、时间和本站链接，标明 NIST，单独标注版权或第三方内容须排除。 |
| NSF | [官方 RSS](https://www.nsf.gov/rss) · [网站政策](https://www.nsf.gov/policies/digital) | 美国机构新闻。只考虑其公有领域文本，保留来源和原文链接，排除另有版权声明的材料。 |
| arXiv cs.AI | [官方订阅](https://info.arxiv.org/help/rss.html) · [格式](https://info.arxiv.org/help/rss_specifications.html) · [API 条款](https://info.arxiv.org/help/api/tou.html) | 论文公告和更新，描述性元数据为 CC0。时间为公告时间，不能推断已经同行评审。只发一次请求，所有环境合计每三秒至多一次，且仅单连接。 |
| TechXplore.com | [RSS 使用条件及人工智能订阅](https://techxplore.com/feeds/) | 允许免费展示。保留原始标题、原链接和 TechXplore.com 署名。排除非本站链接。 |
| MIT News | [AI 专题 RSS](https://news.mit.edu/topic/artificial-intelligence2) · [分发条件](https://news.mit.edu/terms-of-use) | 仅做 AI 专栏标题、发布时间和 MIT News 原文链接索引。不得据此转载文章、图片或摘录。 |
| GOV.UK | [专题 Atom](https://www.gov.uk/search/news-and-communications?keywords=artificial+intelligence) · [使用条件](https://www.gov.uk/help/terms-conditions) | 保留 AI 主题标题、更新时间和原文链接。使用前排除另行授权项。Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). |

只测试固定的 HTTPS 端点，禁用重定向。各源最多读取前 96 KiB，保留已闭合条目的限定字段。仅输出近 30 天内每源至多一条通用或三条专题匹配样本、来源、原题、时间（UTC）、链接和读取统计。无合格样本时以非零退出。统计仅针对读取范围。标题分类来自规则，可能误判。条目中的授权标注、署名要求与适用条款仍须逐源核准，不能从订阅成功推断有权转载文章。禁止保存全文、图片和原始响应。

## 复验

三源检查已暂停。不要重试已拒绝的来源。仅 MIT News 与 GOV.UK 的受限验证见[两源兼容性说明](../../docs/news.md)。以下命令不联网。

```sh
python3 -I -B -S tools/news_research/test_probe.py
python3 -I -B -S tools/news_research/test_snapshot.py
```

草稿 PR 的一次性兼容性工作流已移除。此前每次仅匹配指定仓库、操作者、开发分支、基线和打开或特定更新事件。限公开仓库的标准 Ubuntu 运行器、只读权限及 5 分钟，无凭据、密钥、缓存或上传产物。普通 Actions 日志仍由 GitHub 按仓库策略保留，故只输出可公开的简短元数据。若来源拒绝访问，应暂停该来源，不重试或切换代理。

[GitHub 计费](https://docs.github.com/en/actions/concepts/billing-and-usage)与[附加条款](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)区分项目兼容性测试和生产服务。不得将 Actions 当作新闻服务、CDN 或应用后端。未来生成静态版本需要单独核准许可、发布架构和预算。

## 实测记录

2026-12-29，UTC。仅验证订阅读取、筛选及打包，未抓取链接指向的文章。三次测试均没有 Actions 产物或缓存。

| 运行 | 观测 | 处理 |
| --- | --- | --- |
| [通用源](https://github.com/khazix777/personal-agent-hub-community/actions/runs/52463452306) | NIST、NSF 和 arXiv 均 HTTP 200，完整条目 40、15、0。近 30 天格式有效 5、10、0 | 没有符合主题的标题，测试按预期失败。不用于静态版。 |
| [专题源初测](https://github.com/khazix777/personal-agent-hub-community/actions/runs/52464004800) | MIT News、GOV.UK 均 HTTP 200。MIT 专栏前几条涉及气候和人事，标题缺乏明确主题证据 | 更改过滤条件，两个专题也需标题匹配。 |
| [三源复测](https://github.com/khazix777/personal-agent-hub-community/actions/runs/52464391000) | 06:26:50，TechXplore.com、MIT News、GOV.UK 均 HTTP 200，读取 30,393、98,304、12,806 字节，分别耗时 293、98、610 ms | 完整条目 30、8、20，近 30 天有效 30、8、19。各保留 3 条，合计 9 条。MIT 仅检查前缀。 |

第三次检查的规范 JSON 为 2,689 字节，SHA-256 为 `2978289d8663d7d4627ca5d362a291b362e8cd5a90e299e69fdb98b5ee2dcc66`。在隔离目录从这次运行的三行公开元数据重新生成，结果一致。仅已核对的公开标题索引随版本发布，未加入日志。散列用于核对受信任来源的特定字节，无法单独认证来源、许可或事实。旧日志仅用于核对历史结果，过期后不能打成新版本。

## 历史三源版本的离线核对

原三源方案含已暂停来源，目前只允许离线复核原有数据。不得用新的检查日期重发旧快照。以下步骤需要已审核的规范 JSON 及独立摘要，不接受外部输入。时间窗口已过时不要执行限时预演。每日检查候选独立使用两源计划，不提交原始响应或任务日志。

仅核对随版本发布的静态快照时，在项目根目录执行以下命令。核对摘要和有效期，不修改文件。

```sh
sha256sum tools/news_research/edition.json
python3 -I -B -S tools/news_research/snapshot.py --release-view
```

## 更新边界

静态快照随版本发布。本次没有启用定时器、自动提交、第三方模型或 AI 摘要。两源方案、预算、审核与停止条件见[新闻说明](../../docs/news.md)。公共工作流只用于项目测试，不能充当采集或托管服务。
