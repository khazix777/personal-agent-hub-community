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

Linux 上使用自带标准库的 Python 3.11 以上。前两条命令不联网。后两条只应在访问政策允许、且没有同时执行其他订阅读取时使用。

```sh
python3 -I -B -S tools/news_research/test_probe.py
python3 -I -B -S tools/news_research/test_snapshot.py
python3 -I -B -S tools/news_research/probe.py --check-public-feeds
python3 -I -B -S tools/news_research/probe.py --check-specialist-feeds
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

## 独立审核与刷新

仅 TechXplore.com、MIT News 和 GOV.UK 三个固定专题进入静态候选。每次检查最多三次请求，共 288 KiB 订阅正文，逐源超时 12 秒。每条必须含白名单站点、限定路径、独立有效时间和标题主题词。GOV.UK 保留 Atom 的 updated 时间，其他两源保留发布时间。统一换算 UTC，界面标记 JST。仅保留原题、原链、来源、时间、来源状态和版本信息。缺少确切时间、含危险字符或无法核对的记录跳过，程序不会猜测日期。按规范化标题和链接去重，最多 9 条。规则可能漏掉没有关键词的新闻。

在干净的社区仓库根目录执行。以下命令含一次允许的专题读取，不要紧接上面的实测重复访问。用有权访问订阅的 Linux 或 WSL 运行。禁止使用代理绕过站点限制。不要把外来日志、用户提交的 JSON 或未知 URL 作为输入。

```sh
set -eu
umask 077
mkdir -p .cache
dir=$(mktemp -d .cache/rss.XXXXXX)
python3 -I -B -S tools/news_research/probe.py --check-specialist-feeds > "$dir/samples.ndjson"
python3 -I -B -S tools/news_research/snapshot.py --prepare < "$dir/samples.ndjson" > "$dir/candidate.json"
sha256sum "$dir/candidate.json"
```

更新已有版本时，在 `--prepare` 后附加 `--previous .cache/reviewed.json "$previous_digest"`。必须使用上次独立记录的摘要。三源检查时间跨度不得超过两分钟，拒绝乱序或回放。来源出错时仅保留该源未过期的旧记录，显示失败及上次成功时间。正常读取但没有相关主题时显示无匹配。全失败或无新样本时返回非零。打包时要求检查距今不超过 24 小时、本次至少两个读取成功的来源仍有可展示条目、本次有效标题中至少一条不超过七天。回退条目不补足门槛。达不到时保留上一版，绝不能把错误输出重定向到已有快照。

逐条核对来源、原题、URL、时间、授权和署名要求，确认无例外声明，再从独立核对的记录设置 `digest`。使用同一文件系统上的新文件，验证失败即停。不要提交未审核的快照、临时文件、原始响应或本地配置。

```sh
python3 -I -B -S tools/news_research/snapshot.py --verify "$digest" < "$dir/candidate.json" > "$dir/valid.json" &&
  mv "$dir/valid.json" .cache/reviewed.json
```

本机版使用项目规定的 Python 3.12 环境。审核后仅为这次启动设置 `HUB_NEWS_SNAPSHOT_SHA256` 为该摘要，按本机说明启动服务。本机版只在启动时读取固定文件，校验失败时关闭，同时禁用旧联网开关。清除变量后重新启动即恢复默认模式。在线预演使用相同摘要和文件，编译时嵌入经过二次校验的只读数据，封装于 Worker 内，网页资源没有静态报告文件。

```sh
npm --prefix frontend --ignore-scripts run build
npm --prefix hosted --ignore-scripts run build
HUB_NEWS_SNAPSHOT_SHA256="$digest" npm --prefix frontend run test:e2e -- reviewed-news.spec.ts
cd hosted
node stage-news.mjs "$digest"
node --test tests/news.test.mjs
HUB_NEWS_SNAPSHOT_SHA256="$digest" node --test tests/reviewed-news.mjs
```

预演仅使用本机 Wrangler dry-run、独立临时目录、空环境文件、Miniflare 和模拟账号。不要上传整个目录。生成的 `news-define.json` 仅含本次预演使用的单个编译常量。不含账户、密钥、路由或触发器。正式更新时，只将通过 --verify 和人工核对的规范 JSON 替换到 tools/news_research/edition.json，同步更新 snapshot.py 中的 RELEASE_SHA256 和本期说明，核对变更后经 PR 和既有发布流程发行。线上 configure.mjs 和本机只读取固定文件并校验摘要。普通登录用户仍需同源会话校验才能读取，禁止自定义来源、POST 刷新、任意查询参数和站外读取。按钮仅读取本站，原文仅在用户点击时打开。快照不访问新闻 D1 表，不调用模型。运行中的旧版超过 24 小时显示历史提示，超过 30 天的标题自动移除。不得将历史版本冒充新快照。无关重建仍使用原始检查日期。

## 静态方案的成本与审批边界

本文数据针对独立静态版本。[分源定时检查](../../docs/news.md)未通过云端验证，不启用。当前目标为每日 JST 08:00 由有权访问的维护者核对来源并准备一版。若某来源拒绝访问，暂停该来源及相关批量命令，保留旧版，不换网络重试。不会用 Actions 定时采集。

- 如获批准，可在维护者已有的受控环境中每天运行一个独立的静态版本构建。目标为 JST 08:00，即前一天 UTC 23:00。可在 UTC 22:47 准备，核验完成且达到展示时间再切换版本。失败保留旧版，不重放旧时间。当前未创建定时器或启用发布。
- 如改用公开标准运行器，应先确认实际用途符合项目构建及发布条款，禁止把 Actions 当作通用数据采集算力、静态托管或网页后端。[计划事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)依赖默认分支，可能延迟或被丢弃，公开仓库无活动 60 天可能暂停。不能承诺整点上线。采集、审核、发布应分离，采集不得持有生产令牌。写入仓库、持久托管、权限与自动部署均须另行批准。
- 按每日一次估算，30 天最多 90 次订阅 GET，最多约 8.44 MiB 订阅正文。每次页面打开或手工重读增加一次 Worker 请求及既有会话校验，无新闻表读写、无浏览器自动轮询、无订阅源子请求。1000 次阅读仍占用 1000 次请求。账号总量、生产 CPU 和实际费用没有线上实测。[免费 Worker](https://developers.cloudflare.com/workers/platform/limits/) 上无需执行 XML 解析或定时任务。
- 本次未发现已获许可且可直接验证的预装免费摘要模型，未下载权重、调用 AI 接口或向外传递内容。任何未来摘要都需要独立的模型、内容授权、准确性和预算审核。
