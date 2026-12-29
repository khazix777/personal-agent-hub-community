# 官方 RSS 元数据兼容性验证

此分支只测试独立的订阅读取器，不连接网站、用户数据或发布服务。当前没有定时、快照上传、数据库写入、网页入口变更或 AI 摘要。此次验证不是启用新闻采集的授权。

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

Linux 上使用自带标准库的 Python 3.11 以上。前两条命令不联网。后两条只应在访问政策允许、且没有同时执行其他订阅读取时使用。

```sh
python3 -I -B -S tools/news_research/test_probe.py
python3 -I -B -S tools/news_research/test_snapshot.py
python3 -I -B -S tools/news_research/probe.py --check-public-feeds
python3 -I -B -S tools/news_research/probe.py --check-specialist-feeds
```

一次性兼容性检查仅匹配本仓库指定开发分支的草稿 PR、一次特定提交更新事件和指定基线。本次检查三个专题源及离线快照生成与摘要核对流程，限公开仓库的标准 Ubuntu 运行器、只读权限及 5 分钟。测试不读取凭据或密钥，无缓存和上传产物。普通 Actions 日志仍由 GitHub 按仓库策略保留，故只输出可公开的简短元数据。若来源拒绝访问，应暂停该来源，不重试或切换代理。审查后不要合并本验证工作流。

[GitHub 计费](https://docs.github.com/en/actions/concepts/billing-and-usage)与[附加条款](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)区分项目兼容性测试和生产服务。不得将 Actions 当作新闻服务、CDN 或应用后端。未来生成静态版本需要单独核准许可、发布架构和预算。
