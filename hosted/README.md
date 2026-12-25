# 在线好友版 · 维护者手册

朋友只需要收到**一个正式 HTTPS 网址**。打开后选「注册账号」，输入用户名，按系统提示保存通行密钥。登录可使用同步的通行密钥，或在支持跨设备登录的浏览器选择使用手机扫码。无需为朋友安装任何软件。请只用受信任的个人设备。每个账号只有一把通行密钥，没有密码找回或管理员万能登录。丢失所有副本会失去访问权。网页清缓存不会删除服务器存档。

## 注册与社区权限

普通用户打开网址，选择「注册账号」，输入用户名并创建通行密钥即可。另一个设备选择「使用通行密钥登录」。用户名先去除首尾空白并做 Unicode NFKC 规范化，允许 3–32 位字母、数字、下划线或短横线。新名称按小写键去重。普通注册无需邀请码、邮箱或短信。管理员可以看到用户名、账号类型与停用状态，不得在用户名中填写敏感资料。

### 所有者只需认领一次

1. 在正式 HTTPS 站点的注册页输入 `khazix777`。大小写和全角变体同样保留。页面在浏览器内生成 256 位一次性凭证。不要刷新或切换名字，原始值仅在当前页面内存和同源验证请求中使用。
2. 本人另开标签页，在该站点的 **D1 → hub-friends → Console** 执行自己刚才页面显示的单条 SQL。核对语句只更新 `registration` 的 `claim_hash` 和 `expires`，需要恰好一行生效。只复制本人当前页面的语句，绝不代执行他人的语句。数据库只接收摘要。不要发送截图、记录请求正文或把任何凭证粘贴到聊天。
3. 返回原页，在 10 分钟内点「创建通行密钥」。站点在验证通行密钥后原子创建唯一管理员并清除摘要。过期或关闭页面后重新开始。已认领请直接登录。只有这一步需要所有者证明，以后不再使用认领码。

管理员从顶部「社区管理」核对当前角色和总人数，分页查看用户，暂停或恢复新注册，停用或恢复普通账号。停用立即撤销所有设备会话，保留存档，恢复后须重新登录。没有查看他人牌局、学习进度、问答、通行密钥或修改角色的接口。管理权限只在该站点生效。

### 从旧版升级

- 保留 `0001_online.sql`，只追加 `0002_registration.sql`。旧账号全部保持普通用户，用户 ID、凭证、活动会话、存档、牌副和操作回执保持原样。未使用的邀请和在途验证失效，旧页面应刷新。保留旧字段以免重建有外键的表。新注册在原 `invited_by` 字段使用独立随机值。
- 如已有同名普通账号，认领会中止。不得按名字升级、删除、覆盖或转移存档。先用原通行密钥和受信任渠道确认原持有人身份，获得同意并备份后，由维护者在维护窗口只把原账号改为双方选定的无冲突普通用户名，同步更新规范化小写键并撤销其旧会话。保留原用户 ID 与凭证，验证原持有人可以重新登录且存档未变。再单独认领全新管理员。身份或授权不明就保持原状。
- 迁移前按文末备份步骤核对恢复点。发布失败时暂停注册，检查 D1 迁移记录，修复后重新发布匹配的 Worker。不要重跑旧建表脚本或清空数据。

### 免费额度与防刷

- 验证每 IP 每 10 分钟 40 步。注册发起每 IP 每 10 分钟 10 次、每天 30 次。普通注册额外限制每个规范化用户名每 10 分钟 5 次，全站每 10 分钟 40 次、每天 240 次尝试。普通注册在最终写入时再检查最近 10 分钟 6 人、UTC 每天 20 人的全站上限。管理员认领受 IP、有效期和唯一身份限制。到达限额会拒绝请求。免费 D1 耗尽时已有用户也可能暂时无法登录。分布式请求仍可能占用额度，不能保证拦截所有滥用。
- 默认只启用上述限流，不创建外部资源。需要更强保护时，所有者可在确认 [Turnstile 免费套餐](https://developers.cloudflare.com/turnstile/plans/)后自行开设仅允许正式主机名的 Managed widget。将密钥直接存为该 Worker 的加密 Secret `TURNSTILE_SECRET`，在 D1 的 `registration` 唯一行设置公开的 `sitekey`。无需增加部署令牌权限。只配置一项时普通注册暂停，不能自动放行。两项都移除后恢复限流模式。配置期间已有账号仍可登录。
- 启用后普通注册按需加载 Cloudflare 官方组件，可能需要点按确认，不手输验证码。每次挑战前后都会占用注册尝试次数。后端调用 [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) 校验结果、主机名及 `signup` 动作，超时、无效或配置异常时拒绝注册。涉及该服务的浏览器网络数据由 Cloudflare 处理。不要使用真实用户做预发布测试。

## 范围和数据

- 只部署本目录的 Worker 及构建出的 `dist/`。每位用户独自与电脑对局。没有多人下注、支付、充值或提现。原有 Windows 本机版和启动流程独立运行。两种模式的账号、存档与 AI 设置互不迁移。
- 复用社区 Vue 组件和 180 条词库。构建在隔离目录生成入口，移除更新器，替换登录、会话和模型设置。只开放代码中列出的路径，不挂载本机服务器。JS 实现服务端规则，修改规则时同步运行下方 Python 对照测试。发牌使用服务器安全随机数。五人桌单独练习，三个房间共用一个虚拟钱包。打开牌室时每约 1.7 秒推进一次电脑行动，页面隐藏或离开时暂停。日语按日本日期排期。
- D1 保存用户名、通行密钥公钥与计数、短期验证记录、会话摘要、当前牌局及筹码、最近 100 副桥牌（界面列 12 副）、学习进度、限流计数。手机端只收到允许展示的牌。日语的对错由服务端判定。每项存档有版本号，每次改变使用唯一操作编号。单条条件更新同时提交存档、回执和已结束牌副，三个房间及钱包共用版本。每项保留最近 128 个版本的回执，旧版本拒写。断线自动重试一次游戏或学习提交，冲突后刷新核对。额度不足、数据库异常时停止写入，不切换临时库。
- 通行密钥使用 SimpleWebAuthn 验证站点和用户，挑战有效期 180 秒且只能使用一次。7 天会话使用 Secure、HttpOnly、SameSite=Strict Cookie，退出即撤销。所有写请求校验来源，应用请求另校验会话标记。登录流程每 IP 每 10 分钟最多 40 步，单密钥每 10 分钟最多验证 12 次，每账号每分钟最多 120 次应用写请求。限流存储带时间窗口的摘要，过期记录随新验证清理。不要启用请求体、查询串或 Cookie 日志。
- 云模型只接收本人在「AI 模型设置」提交的单个问题，平台处理请求需要接收网络元数据。本站不保存问答正文，结果按纯文本展示。不要输入任何敏感信息。可由维护者通过 D1 核对用户身份后撤销会话及删除账号，按外键级联删除存档，并清理推理计数和受控备份。恢复前需重放已批准的删除请求。

## 从干净的社区候选验证

维护者使用 Node 24 和项目内依赖。以下命令从社区版根目录执行。不要在安装本机版的旧目录发布，不要把仓库根目录设为静态网站。只有运行规则对照测试才需要项目 Python 3.12 和 backend 的依赖。

```sh
npm --prefix frontend ci
npm --prefix hosted ci
uv venv .venv
uv pip install --requirement backend/requirements.lock
cd hosted
npm run build
npm test
```

测试使用 Playwright 的 Chromium。可设置 HUB_CHROMIUM 为现有 Chromium 可执行文件。若尚未安装浏览器，在 frontend 目录用项目内的 Playwright 安装 Chromium。测试占用本机 8793 端口，在临时本地 D1 上运行真实 Worker 包，使用合成账号、Chromium 虚拟验证器与测试专用的模拟模型。默认配置没有 AI 绑定，也不发送真实推理。构建和测试均不需要 Cloudflare 登录。

本机交互验收在 hosted 目录执行。只使用默认配置，勿对真实配置运行开发服务器。

```sh
npx --no-install wrangler d1 migrations apply hub-friends --local
npm run preview
```

只在本机浏览器打开 `http://localhost:8793`，用合成用户名直接注册。这个回环地址仅供测试，不能转发给朋友。手动预览的云问答处于关闭状态。

## 用社区仓库的 GitHub Actions 发布

这是仓库所有者的操作。先审查变更并合入社区版 main。使用 [GitHub 公共仓库的免费标准 Linux 运行器](https://docs.github.com/en/billing/concepts/product-billing/github-actions)和 [Cloudflare API 令牌](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)。无需启用 Workers Builds、付费运行器或任何付费套餐。发布前核对个人账户仍为 **Workers Free**、D1 和 workers.dev 可用。遇到付款、升级、要求扩大权限或无法确认套餐时停止。

1. 在[社区仓库的 Environments](https://github.com/khazix777/personal-agent-hub-community/settings/environments) 建立 `hub-production`。[限制部署分支](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)选 **Selected branches and tags**，仅添加 **Branch** 类型的 `main`，不允许标签。先完成限制再保存令牌。没有该保护时请停止。定期审核所有能修改 main 和环境的人及应用。
2. 核对已有的独立 D1 `hub-friends`，不要重复建库。将下表四项作为该环境的 **Environment variables**。ID 和子域由所有者核对，避免在代码、截图或运行日志中公布。

| 变量 | 取值 |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | 个人 Free 账户的 32 位小写十六进制 ID |
| `HUB_D1_DATABASE_ID` | 上述数据库的 UUID，勿填库名 |
| `HUB_SUBDOMAIN` | 个人 workers.dev 子域前缀，不含协议、Worker 名及域名后缀 |
| `HUB_ENABLE_FREE_AI` | 首次填 `false`。仅在完成下文 AI 免费资格、条款和授权核对后才能改为 `true` 并重新发布 |

3. 本人到 Cloudflare 的 API Tokens 页面撤销先前未使用的部署令牌，重新创建有效期 90 天、资源只选该个人账户的自定义令牌。账户权限仅 **Workers Scripts Edit、D1 Edit、Account Settings Read**。本人将新值直接粘贴到上面受限环境的 **Environment secrets**，名称为 `CLOUDFLARE_API_TOKEN`。不要使用普通仓库变量、整个仓库共享的密钥、构建平台默认令牌、聊天、命令行或工作流输入来传递。到期前按相同范围轮换，泄露立即撤销。
4. 首次发布保持仓库变量 `HUB_AUTO_DEPLOY` 未设置。由所有者打开 **Actions → Deploy hub-friends → Run workflow**，选择 `main`，核对当前提交、迁移和免费套餐后勾选 `workers_free`。先按下文做好备份，核对 D1 恢复点，再勾选 `backup_ready`。两项缺一将跳过发布。只运行官方社区仓库当前 main，分支、标签、分叉、其他触发人及过期提交均不发布。不要开启调试日志。
5. 流程串行构建两套前端，生成临时配置，应用待执行的 D1 迁移，执行 Worker 预检，最后发布在线 Worker 及其静态资源。令牌只提供给迁移和正式部署命令。失败即停。迁移与部署并非同一事务，失败后先检查迁移记录和在线版本，不要删库重试。上线后在 Cloudflare 控制台核对 HTTPS 域名，并用合成账号验收。
6. 首次手动发布成功且所有者另行同意后，才可在 **Settings → Secrets and variables → Actions → Variables** 设置**仓库变量** `HUB_AUTO_DEPLOY=true`，允许所有者推送经审核的 main 更新时发布。自动发布不会执行迁移。仅限已经手动迁移并验收的版本，从社区仓库的 hosted 目录执行 `sha256sum migrations/*.sql | sha256sum`，将输出的摘要设为生产环境变量 `HUB_APPROVED_SCHEMA`。摘要不一致时自动发布停止。迁移有变动须先备份并手动发布，再更新摘要。任务判断在进入环境前执行，所以此开关不能仅设在环境内。删除此变量即可恢复仅手动发布。套餐、权限或迁移有变化时先关掉自动发布，重新核对。

## 仅供新建独立站点的本机发布步骤

已有上述 GitHub Actions 环境时跳过以下建库、登录及命令行部署命令。两种途径都要核验域名、管理员身份及免费模型资格。

1. 仅在持有人明确授权发布后继续。若另设预发布站，必须使用另一个 Worker 名、单独创建的 D1 和各自的配置、认领摘要与测试账号。仅改变 URL 无法隔离数据，禁止从生产复制数据或共用数据库。默认的本地模拟器已使用独立存储。使用本人的 Cloudflare 账号，在控制台核对 **Workers Free**、D1 免费额度和可用的 workers.dev 子域。不能确认免费状态、出现付款要求、已有付费用量或模型不再免费时停止。无需绑卡、购买域名、预付额度或开通付费套餐。确认账号下没有同名 Worker 或数据库，避免覆盖其他服务。
2. 在已通过上述检查的 hosted 目录执行以下命令。本人在浏览器完成登录授权。若有多个账号，先选定个人账号并设置当前进程的 CLOUDFLARE_ACCOUNT_ID，再继续。请勿把凭据发给任何人。

```sh
npx --no-install wrangler login
npx --no-install wrangler whoami
npx --no-install wrangler d1 create hub-friends
```

3. 用真实个人账号 ID、刚创建的数据库 UUID 及个人 workers.dev 子域前缀替换下方三个变量。不要填写完整域名。若创建命令询问是否自动写配置，请跳过，保留默认本地配置。脚本只生成已忽略的本机部署文件。开关是维护者对套餐的确认，Worker 不能自行查询账号账单。先不开 AI，核对生成文件中的名称、域名和绑定。

```sh
node configure.mjs "$ACCOUNT_ID" "$DATABASE_ID" "$SUBDOMAIN" --workers-free
npx --no-install wrangler d1 migrations apply hub-friends --remote -c wrangler.live.json
npx --no-install wrangler deploy --dry-run -c wrangler.live.json
npx --no-install wrangler deploy -c wrangler.live.json
```

4. 确认部署返回的 HTTPS 地址与配置的 ORIGIN 完全一致。不要更换域名，通行密钥绑定原站点。按上文流程认领管理员，先用合成普通账号验收，再分享网址。
5. 再次核对 [Workers AI 价格和付费例外](https://developers.cloudflare.com/workers-ai/platform/pricing/) 与 [Gemma 4 模型目录及条款](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)。确认账号为 Free、模型对该账号可用且持有人允许调用后，才使用下方配置并部署。只有一个官方 AI 绑定，不接受客户端选择模型或工具。没有付费回退路径。停用时去掉最后一个参数重新生成并部署，其他业务继续运行。

```sh
node configure.mjs "$ACCOUNT_ID" "$DATABASE_ID" "$SUBDOMAIN" --workers-free --free-ai
npx --no-install wrangler deploy --dry-run -c wrangler.live.json
npx --no-install wrangler deploy -c wrangler.live.json
```

6. 在真实站点验证 TLS、桌面与手机注册、跨设备登录、账号隔离、每种应用一轮、退出失效和一次获准的真实模型问答。在控制台核对 CPU P99、错误、D1 行数与 AI 消耗，确认没有计费用量。超出指标立即暂停注册、停用 AI 或暂停服务，不升级。发布前后都不要把密钥或真实存档打包进代码。

## 免费层边界

- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 每天 10 万请求，单次 CPU 10 ms、内存 128 MB、压缩脚本 3 MB。本站所有路径先经过 Worker。未隐藏的模拟牌室每小时约 2,118 次轮询。少量朋友试用也要看实际消耗，流量或 CPU 超限可能在应用响应之前被平台阻断。
- [D1 免费额度](https://developers.cloudflare.com/d1/platform/pricing/) 每天读取 500 万行、写入 10 万行，账号总存储 5 GB。[单库上限](https://developers.cloudflare.com/d1/platform/limits/) 500 MB。每个库串行执行 SQL，索引、回执和限流会增加写入量。不要按一次点击一行估算。[读或写的每日额度用尽后，查询也会失败](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)，包括登录、读取和保存。已有数据保留，等待 UTC 00:00（日本 09:00）重置后重新读取，勿新建空档覆盖。账户内其他应用也共享额度。
- Workers AI 每天 10,000 Neurons，UTC 零点重置。固定使用 `@cf/google/gemma-4-26b-a4b-it`，官方列有函数调用能力，此应用不提供工具。每问最多 900 UTF-8 字节、512 输出 token，按每百万输入 9,091、输出 27,273 Neurons 估算，若单次合计输入 1,200 token 且输出满额，100 次约 2,487 Neurons。实际数值由模型和平台决定。全站每天最多 100 次、同时 2 次，每人每天 10 次、同时 1 次、间隔至少 20 秒。先在数据库原子预留，失败也占一次，不重试、不换供应商。异常中断可能占住名额，保守停用到过期清理。真实账号和生产 CPU 均须上线复核。

## 备份、停服和恢复

每次迁移前暂停入口并做独立备份。将 OUT 指向受控、加密的位置，勿放入静态资源、版本库或公开共享。导出含个人数据和未结束牌面。记录导出时刻和恢复点。以下命令仅在授权维护窗口内使用。

```sh
npx --no-install wrangler d1 export hub-friends --remote -c wrangler.live.json --output "$OUT"
npx --no-install wrangler d1 time-travel info hub-friends -c wrangler.live.json
```

[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) 在免费套餐保留 7 天。回滚会影响所有账号并丢失目标时刻之后的更改，必须先确认目标、另备现状并获得批准。以下两种方式任选一种。优先在新空库验证 SQL 备份，再切换原站点的数据库绑定，绝不对现有库导入覆盖。

```sh
npx --no-install wrangler d1 time-travel restore hub-friends --timestamp "$UTC_TIME" -c wrangler.live.json
# 或恢复到新建的独立空库
npx --no-install wrangler d1 execute "$EMPTY_DATABASE" --remote --file "$OUT" -c wrangler.live.json
```

核对迁移版本、账号数、存档版本、四项触发器和牌局记录。恢复后在重新开放前撤销所有旧会话、未完成验证及未使用的认领摘要，重新核对当日 AI 配额。用两个合成账号验证跨账号隔离及重登，确认无误再恢复入口。
