# 在线好友版 · 维护者手册

朋友只需要收到**一个正式 HTTPS 网址和邀请码**。打开后选「注册账号」，输入用户名、邀请码，按系统提示保存通行密钥。登录可使用同步的通行密钥，或在支持跨设备登录的浏览器选择使用手机扫码。无需为朋友安装任何软件。请只用受信任的个人设备。每个账号只有一把通行密钥，没有密码找回或管理员万能登录。丢失所有副本会失去访问权。网页清缓存不会删除服务器存档。

## 在「AI 模型设置」使用个人 API

登录后选择「个人 API」，先确认供应商和模型，再在密码框输入本人签发的 API 密钥。请核对所选供应商，不要使用第三方转发凭据。每次确认实际所在地和本人账号符合供应商条款、勾选费用告知后，主动选择「测试连接」或「发送问题」。两种操作均可能计入个人供应商账单，与内置 Gemma 的免费额度和开关相互独立。模型权限、地区、可用额度及价格以供应商账号为准。不会代办订阅、使用网站维护者的账号或自动更换模型。取消等待不能撤销已发送的请求。超时、报错或断网后，请先向供应商核对用量。

- 密钥仅暂留在本页遮罩输入框。清除、切换供应商或模式、离开设置、刷新、退出、切号和会话到期均需重输。不要保存在密码管理器、截图或聊天中。请选择可信设备和浏览器，使用限制权限和预算的独立密钥。怀疑泄露时请立即到供应商处撤销。本站服务器会在内存处理密钥并通过 HTTPS 转发，无法对服务器隐藏它。禁止记录请求体、认证头或回答，勿开启请求捕获、跟踪或调试日志。
- 仅使用获准供应商的固定官方接口。上游仅收到密钥、当前问题或固定测试短句和必要的模型参数。不会发送账号、应用存档、对话历史、Cookie 或邀请信息。供应商按其条款处理数据。上限为 900 UTF-8 字节问题、测试 64 或问答 512 输出 token、25 秒上游超时、64 KiB 响应和 4000 个 UTF-16 代码单元正文。只显示纯文本。
- UTC 每天每用户 20 次、全站 200 次，同时最多 1 和 2 次，10 秒内最多 1 和 5 次。另限每人每分钟 6 次、全站每天 600 次通过格式验证的尝试。失败也可能占用。D1 在发送前一次性按用户和请求 UUID 预留，拒绝重复，时间偏差不超过 5 分钟。复用 attempts 的 p: 前缀，n 为 UTC 秒数，正数表示预留中（60 秒租约），完成后取负，次日 00:10 UTC 后清理。保留跨日重放保护。每次最多一次上游请求，遇数据库异常停止，仍受全站 Workers 和 D1 额度限制。
- 该功能无需额外迁移、站点模型凭据、付费套餐或开关变更。手动本机预览禁用个人 API 转发，自动化测试在本地拦截所有外发请求。正式站点请先用合成账号检查页面和清除流程，实际调用仅由密钥持有人同意后本人发起。

### 供应商资格与维护

- 个人 API 默认选择 `DeepSeek`。中国大陆用户可优先考虑，但仍须遵守开放平台协议。只使用本人有权使用的密钥，禁止共享。不同供应商不自动切换。页面列有各家官方链接。
- `OpenAI` 仅对明确列入 [地区表](src/eligibility.mjs) 的网络开放。2026-12-26 UTC 核对官方 API 支持地区，共 208 项。乌克兰标注有部分例外，无法仅凭国家代码识别，故 207 项允许。中国大陆、香港、澳门、缺失和未列代码均拒绝。地理初筛可能误判，无法证明用户身份、实际位置、账号资格或供应商是否接受请求。每次发布前请从页面「支持地区」重新比对全表，若有变动须复核两位代码、例外和测试。
- `Gemini` 暂停所有在线消费入口，保留适配器。依据[使用限制](https://aistudio.google.com/docs/terms#use-restrictions)和[适用地区](https://aistudio.google.com/docs/available-regions)，需满足年龄、受众、开发用途及地区等条件。
- 同源已认证的 GET /api/ai/eligibility 仅返回三个服务可用标志。它不扣推理次数，也不记录国家或地址。每次打开页面增加一次 Worker 请求和一次会话查询。POST /api/ai/personal 在读取请求体前对目标供应商重新核验，只信任 [Worker 的 request.cf.country](https://developers.cloudflare.com/workers/runtime-apis/request/#incomingrequestcfproperties)，忽略客户端位置声明。请求头选择的供应商须与正文一致，并逐项验证模型及确认字段。旧页面请刷新后再使用。拒绝的请求仍占平台请求和会话读取资源，但不会写入推理限额或转发。数据库异常时停止，禁止添加地区覆盖配置。
- 资格判定只适用于在线个人 API。内置模型继续使用原部署开关，无需修改绑定、迁移数据或开启计费。测试仅用独立的 Miniflare 模拟配置，覆盖来源校验、跨网络旧页面、伪造位置、不可用供应商、零扣减及密钥清除。

## 共享注册邀请码

朋友在原来的注册页输入用户名和邀请码，分别创建自己的通行密钥。共享码只用于新建普通账号，不能登录、找回账号、授予管理权限或查看别人的存档。请只私下分享；持码人可以转发，名额按成功创建的账号计数，无法限制每个自然人只用一次。

升级前先按文末备份原库并确认 D1 恢复点。核对社区版 main 后，从受保护的 GitHub Actions 手动发布。保留 `0001_online.sql`，按顺序应用 `0002_shared_invites.sql`。后者新增 `shared_invitations` 并更新注册触发器，无需重建账号表、重发旧码或导入旧数据。核对迁移成功后再发放共享码。若迁移或部署失败，停止发码，核查迁移记录，勿清库重试。

在受信任的本地终端进入 `hosted` 目录。用 `npm run invite` 生成原有的 48 小时一次性码。用 `npm run invite -- --shared` 生成 7 天有效、最多成功注册 20 个账号的共享码。禁止在 CI、公开日志或录屏中运行。只把显示的原码私下发给朋友。脚本随机生成 32 字节，编码为无填充的 base64url，再对这串 43 字符的 UTF-8 文本做 SHA-256 并将摘要编码为无填充的 base64url。

脚本输出含摘要的两条独立 SQL。**发放时只执行 INSERT**，在生产 D1 控制台确认写入一行。保留摘要用于查询和撤回。下面的 `<HASH>` 表示该摘要，不能填入原码。

```sql
INSERT INTO shared_invitations(hash,expires) VALUES ('<HASH>',unixepoch()+604800);
```

核对剩余名额和有效期（UTC）可单独执行以下查询。

```sql
SELECT remaining,datetime(expires,'unixepoch') AS expires_utc,revoked
FROM shared_invitations WHERE hash='<HASH>';
```

只在撤回时执行下方语句。撤回立即阻止尚未完成的注册，不影响已注册用户。不要重置旧码计数或使用替换写入，需更多名额时生成新码。

```sql
UPDATE shared_invitations SET revoked=1 WHERE hash='<HASH>';
```

通行密钥验证成功后，数据库用同一批次提交新账号、名额扣减和会话。无效验证、用户名冲突、名额耗尽或事务失败不扣名额。已成功提交但网络中断时，直接用新通行密钥登录。尝试次数与成功名额分开计算。共享码每 10 分钟最多发起 30 次、每天 80 次，全站有效邀请码每 10 分钟 100 次、每天 300 次，按 UTC 时间窗口统计。共享网络也受 IP 限制。

## 范围和数据

- 只部署本目录的 Worker 及构建出的 `dist/`。每位用户独自与电脑对局。没有多人下注、支付、充值或提现。原有 Windows 本机版和启动流程独立运行。两种模式的账号、存档与 AI 设置互不迁移。
- 复用社区 Vue 组件和 180 条词库。构建在隔离目录生成入口，移除更新器，替换登录、会话和模型设置。只开放代码中列出的路径，不挂载本机服务器。JS 实现服务端规则，修改规则时同步运行下方 Python 对照测试。发牌使用服务器安全随机数。[模拟训练和版本记录](../docs/card-training.md)包括模型适用范围和复现实验。五人桌单独练习，三个房间共用一个虚拟钱包。打开牌室时每约 1.5 秒推进一次电脑行动，页面隐藏或离开时暂停。日语按日本日期排期。
- D1 保存用户名、通行密钥公钥与计数、短期验证记录、会话摘要、当前牌局及筹码、最近 100 副桥牌（界面列 12 副）、学习进度、限流计数。手机端只收到允许展示的牌。日语的对错由服务端判定。每项存档有版本号，每次改变使用唯一操作编号。单条条件更新同时提交存档、回执和已结束牌副，三个房间及钱包共用版本。每项保留最近 128 个版本的回执，旧版本拒写。断线自动重试一次游戏或学习提交，冲突后刷新核对。额度不足、数据库异常时停止写入，不切换临时库。
- 通行密钥使用 SimpleWebAuthn 验证站点和用户，挑战有效期 180 秒且只能使用一次。7 天会话使用 Secure、HttpOnly、SameSite=Strict Cookie，退出即撤销。所有写请求校验来源，应用请求另校验会话标记。登录流程每 IP 每 10 分钟最多 40 步，一次性邀请码每 10 分钟最多发起 5 次，单密钥每 10 分钟最多验证 12 次，每账号每分钟最多 120 次应用写请求。限流存储带时间窗口的摘要，过期记录随新验证清理。不要启用请求体、查询串或 Cookie 日志。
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
npm run invite
```

将输出中的 **SQL 那一行**作为下一条命令的 SQL 参数，切勿把邀请码本身放到命令行、URL 或提交里。

```sh
npx --no-install wrangler d1 execute hub-friends --local --command "$SQL"
npm run preview
```

只在本机浏览器打开 `http://localhost:8793`，使用刚生成的邀请码。这个回环地址仅供测试，不能转发给朋友。手动预览的云问答处于关闭状态，请勿在预览输入真实密钥。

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
4. 首次发布保持仓库变量 `HUB_AUTO_DEPLOY` 未设置。由所有者打开 **Actions → Deploy hub-friends → Run workflow**，选择 `main`，核对当前提交、迁移和免费套餐后勾选 `workers_free`。在已有数据的库上迁移前按下文做备份。只运行官方社区仓库当前 main，分支、标签、分叉、其他触发人及过期提交均不发布。不要开启调试日志。
5. 流程串行构建两套前端，生成临时配置，应用待执行的 D1 迁移，执行 Worker 预检，最后发布在线 Worker 及其静态资源。令牌只提供给迁移和正式部署命令。失败即停。迁移与部署并非同一事务，失败后先检查迁移记录和在线版本，不要删库重试。上线后在 Cloudflare 控制台核对 HTTPS 域名，并按下文第 4 步验收、发邀请。
6. 首次手动发布成功且所有者另行同意后，才可在 **Settings → Secrets and variables → Actions → Variables** 设置**仓库变量** `HUB_AUTO_DEPLOY=true`，允许所有者推送经审核的 main 更新时发布。任务判断在进入环境前执行，所以此开关不能仅设在环境内。删除此变量即可恢复仅手动发布。套餐、权限或迁移有变化时先关掉自动发布，重新核对。

## 仅供新建独立站点的本机发布步骤

已有上述 GitHub Actions 环境时跳过以下建库、登录及命令行部署命令。两种途径都要核验域名、邀请码及免费模型资格。

1. 仅在持有人明确授权发布后继续。若另设预发布站，必须使用另一个 Worker 名、单独创建的 D1 和各自的配置、邀请码与测试账号。仅改变 URL 无法隔离数据，禁止从生产复制数据或共用数据库。默认的本地模拟器已使用独立存储。使用本人的 Cloudflare 账号，在控制台核对 **Workers Free**、D1 免费额度和可用的 workers.dev 子域。不能确认免费状态、出现付款要求、已有付费用量或模型不再免费时停止。无需绑卡、购买域名、预付额度或开通付费套餐。确认账号下没有同名 Worker 或数据库，避免覆盖其他服务。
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

4. 确认部署返回的 HTTPS 地址与配置的 ORIGIN 完全一致。不要更换域名，通行密钥绑定原站点。按上文生成个人或共享邀请码，先用合成账号验收。
5. 再次核对 [Workers AI 价格和付费例外](https://developers.cloudflare.com/workers-ai/platform/pricing/) 与 [Gemma 4 模型目录及条款](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)。确认账号为 Free、模型对该账号可用且持有人允许调用后，才使用下方配置并部署。内置问答只有一个官方 AI 绑定，不接受客户端选择模型或工具。没有付费回退路径。停用时去掉最后一个参数重新生成并部署，其他业务继续运行。

```sh
node configure.mjs "$ACCOUNT_ID" "$DATABASE_ID" "$SUBDOMAIN" --workers-free --free-ai
npx --no-install wrangler deploy --dry-run -c wrangler.live.json
npx --no-install wrangler deploy -c wrangler.live.json
```

6. 在真实站点验证 TLS、桌面与手机注册、跨设备登录、账号隔离、每种应用一轮、退出失效和一次获准的真实模型问答。在控制台核对 CPU P99、错误、D1 行数与 AI 消耗，确认没有计费用量。超出指标立即停发邀请、停用 AI 或暂停服务，不升级。发布前后都不要把密钥或真实存档打包进代码。

## 免费层边界

- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 每天 10 万请求，单次 CPU 10 ms、内存 128 MB、未压缩脚本 64 MiB。本站所有路径先经过 Worker。未隐藏的模拟牌室每小时约 2,400 次轮询。少量朋友试用也要看实际消耗，流量或 CPU 超限可能在应用响应之前被平台阻断。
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

核对迁移版本、账号数、存档版本、四项触发器和牌局记录。恢复后在重新开放前撤销所有旧会话、未完成验证、未用邀请和仍有效的共享码，重新核对当日 AI 配额。用两个合成账号验证跨账号隔离及重登，确认无误再恢复入口。
