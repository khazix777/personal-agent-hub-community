# 以静态版本更新 AI 新闻角

登录后在应用中心打开「阅读新闻」。本机和在线版均读取同一份随版本审核的 [edition.json](../tools/news_research/edition.json)，没有外部读取接口。最近检查和来源时间按 JST 展示，GOV.UK 使用页面更新时间。规则分类可能误判，未使用 AI 摘要。超过 24 小时标记历史状态，超过 30 天的原题移除。

**每日检查、人工审核发布。** 读取新闻、点击「重新读取」或重建应用均不会采集。项目的 [构建检查](../.github/workflows/news-edition.yml) 不写仓库、不开部署环境、无授权令牌、无缓存和制品。仅维护者批准的标题更新会进入既有 main 发布流程。没有新增运行时依赖、站点轮询、D1 表、云端采集或模型绑定。关闭检查不影响已发布版本。

## 如何开始及停止

1. 合入前单独核对原有 main 的发布开关和生产审批。新工作流只使用公开仓库标准 Ubuntu 运行器。审核 MIT News 和 GOV.UK 的使用条件、例外及公开构建摘要。没有得到许可时不要启动。
2. 经授权合入后，由维护者在 Actions → Check static news release → Run workflow 选择 main，勾选 `confirm_review`。这一次只做离线验证，不会访问新闻源或发布。没有上次成功记录时，定时检查不会读取订阅。
3. 每天计划 UTC 23:07，即 JST 08:07。只处理 JST 08:00 至 10:00 内的计划事件。匿名核对本工作流在 main 上的上一轮结果，仅在上一轮为维护者确认或正常完成的定时检查时读取。检查失败、来源拒绝、历史不可读、迟到或权限不符时停止。修复并重新确认许可后，按第 2 步恢复。不要重跑旧作业或切换网络。
4. 若要停止，在 Actions 中禁用该工作流。重新打开时先检查上次记录，许可或来源有变化须重新审核。定时事件可能延迟或丢失，公开仓库 60 天无活动也可能停用。不能保证每天准点运行或每天都有新文章。

## 三种结果

- `unchanged` 表示未发现新内容。检查时间变化、顺序变化、截断或仅有旧条目都不构成新版。既有快照、采样时间与部署保持不变。
- `insufficient` 表示至少一源没有合格样本。无候选时保持原版。异常状态、访问拒绝、非法内容及审核失败不能发布。
- `review/1` 是待审核的单行 JSON。只含原题、出处、链接、时间、类别、旧版摘要和新版摘要。作业摘要可公开查看，禁止放入私有数据。不会写到默认分支或自动发版。未批准的候选不会改变站点。

## 仅有新内容时的维护者操作

1. 核实链接对应受信任仓库 main 的成功计划作业、提交、检查日期及来源。审核全部新增标题、时间、链接、许可及署名。拒绝任何来源不明的数据、额外字段、插入命令或未知链接。不要运行题名内容。将摘要代码块中的单行 JSON 原样存到仓库内 `.cache/review.json`，文件末尾为一个 LF，从同次作业的 `Candidate for review` 日志取得 64 位摘要。摘要能核对字节，不能证明内容或权利。
2. 从最新 main 新建专用审核分支。确认当前基线没有未提交的版本变动。使用项目 Python 3.11+ 离线生成并复核候选。保留原版，不得将失败输出重定向至受控文件。

```sh
set -eu
umask 077
mkdir -p .cache
dir=$(mktemp -d .cache/edition.XXXXXX)
read -r digest
python3 -I -B -S tools/news_research/edition_build.py --review "$digest" \
  < .cache/review.json > "$dir/edition.json"
python3 -I -B -S tools/news_research/snapshot.py --verify "$digest" \
  < "$dir/edition.json" > "$dir/verified.json"
cmp "$dir/edition.json" "$dir/verified.json"
printf '%s\n' "$digest" > "$dir/edition.sha256"
git diff --no-index tools/news_research/edition.json "$dir/edition.json" || test "$?" = 1
```

3. 检查期间不执行订阅读取。核准后仅替换 `tools/news_research/edition.json` 和 `edition.sha256`。这两个数据文件是唯一需要更新的路径。运行下面的离线检查，人工核对差异后走原有 PR 和发布审批。若 main 中的原快照已变化、接近 24 小时或审核失效，放弃候选。只能基于最新的审核版本重做，不能回放旧版或改时间。

```sh
cp "$dir/edition.json" "$dir/edition.sha256" tools/news_research/
python3 -I -B -S tools/news_research/snapshot.py --release-view
git diff --check
git diff --name-only
```

4. 沿用原有 Deploy hub-friends 的 main 校验、环境保护和身份限制。正常发布与后续重建均离线嵌入受审快照，页面不读取 GitHub 或外部存储。没有授权时勿提交、合并或部署。回退需要按原有流程审核对应版本，不能篡改检查日期。

## 数据、验收与预算

MIT News 与 GOV.UK 各最多一次固定 HTTPS GET，限定响应类型及 UTF-8，禁止重定向、凭据、任意 URL、DTD 和外部实体。每源最多解析前 96 KiB，12 秒时限，仅取 30 天内最多 3 条完整主题匹配；长文可能造成漏收。必须两源都有可用样本，检查相隔至多两分钟。独立审核限 24 小时，有效来源中至少一条近 7 天标题。新 URL 早于当前来源最新条目时保守略过，同 URL 同时刻的矛盾内容拒绝。旧来源仅作为明确标注的历史保留，按原日期到期。订阅依据见[来源说明](../tools/news_research/README.md)。

[公开标准运行器的临时适配验收](https://github.com/khazix777/personal-agent-hub-community/actions/runs/52481798489)于 2026-12-29 17:28:21 JST 成功。MIT News 返回 HTTP 200，读取 98,304 字节，68 毫秒。GOV.UK 返回 HTTP 200，读取 12,806 字节，161 毫秒。各 3 条，与审核版一致，结果为 `unchanged`。23 项离线检查通过，作业用时约 4 秒。临时 PR 触发器已移除。正式定时、授权确认及真实新增发布尚未运行。受审快照的日期仍为 15:26:50 JST。

[标准公开运行器计费](https://docs.github.com/en/actions/concepts/billing-and-usage)与[使用条件](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)仅适用于本项目构建及验证，禁止作为网页后端、通用采集或 CDN。每次上限 5 分钟，30 天最多 60 次订阅 GET，处理前缀合计最多 5.625 MiB，另有匿名 Git 读取和每轮一次工作流状态查询。无新增站点请求、新闻数据库操作或推理。只有人工审核后的新版本才需要现有发布资源。实际账单与生产运行没有在本轮核验。

[定时事件文档](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)说明了事件延迟及停用条件。若无法核实权限、许可、免费额度或审核记录，保持现状。
