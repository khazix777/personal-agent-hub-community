# 在线好友版 · 维护者手册

朋友只需要收到**一个正式 HTTPS 网址和一次性邀请码**。打开后选「注册账号」，输入用户名、邀请码，按系统提示保存通行密钥。登录可使用同步的通行密钥，或在支持跨设备登录的浏览器选择使用手机扫码。无需为朋友安装任何软件。请只用受信任的个人设备。每个账号只有一把通行密钥，没有密码找回或管理员万能登录。丢失所有副本会失去访问权。网页清缓存不会删除服务器存档。

## 范围和数据

- 只部署本目录的 Worker 及构建出的 `dist/`。每位用户独自与电脑对局。没有多人下注、支付、充值或提现。原有 Windows 本机版和启动流程独立运行。两种模式的账号、存档与 AI 设置互不迁移。
- 复用社区 Vue 组件和 180 条词库。构建在隔离目录生成入口，移除更新器，替换登录、会话和模型设置。只开放代码中列出的路径，不挂载本机服务器。JS 实现服务端规则，修改规则时同步运行下方 Python 对照测试。发牌使用服务器安全随机数。五人桌单独练习，三个房间共用一个虚拟钱包。打开牌室时每约 1.7 秒推进一次电脑行动，页面隐藏或离开时暂停。日语按日本日期排期。
- D1 保存用户名、通行密钥公钥与计数、短期验证记录、会话摘要、当前牌局及筹码、最近 100 副桥牌（界面列 12 副）、学习进度、限流计数。手机端只收到允许展示的牌。日语的对错由服务端判定。每项存档有版本号，每次改变使用唯一操作编号。单条条件更新同时提交存档、回执和已结束牌副，三个房间及钱包共用版本。每项保留最近 128 个版本的回执，旧版本拒写。断线自动重试一次游戏或学习提交，冲突后刷新核对。额度不足、数据库异常时停止写入，不切换临时库。
- 通行密钥使用 SimpleWebAuthn 验证站点和用户，挑战有效期 180 秒且只能使用一次。7 天会话使用 Secure、HttpOnly、SameSite=Strict Cookie，退出即撤销。所有写请求校验来源，应用请求另校验会话标记。登录流程每 IP 每 10 分钟最多 40 步，单邀请码每 10 分钟最多发起 5 次，单密钥每 10 分钟最多验证 12 次，每账号每分钟最多 120 次应用写请求。限流存储带时间窗口的摘要，过期记录随新验证清理。不要启用请求体、查询串或 Cookie 日志。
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

只在本机浏览器打开 `http://localhost:8793`，使用刚生成的邀请码。这个回环地址仅供测试，不能转发给朋友。手动预览的云问答处于关闭状态。

## 个人免费账号发布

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

4. 确认部署返回的 HTTPS 地址与配置的 ORIGIN 完全一致。不要更换域名，通行密钥绑定原站点。按前文方法单独运行 `npm run invite`，在 **该 D1 的控制台**执行生成的 INSERT 语句。一个码一人，48 小时内有效，首次成功注册即作废。先用合成账号验收，再逐人私下发送正式网址和各自的邀请码。
5. 再次核对 [Workers AI 价格和付费例外](https://developers.cloudflare.com/workers-ai/platform/pricing/) 与 [Gemma 4 模型目录及条款](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)。确认账号为 Free、模型对该账号可用且持有人允许调用后，才使用下方配置并部署。只有一个官方 AI 绑定，不接受客户端选择模型或工具。没有付费回退路径。停用时去掉最后一个参数重新生成并部署，其他业务继续运行。

```sh
node configure.mjs "$ACCOUNT_ID" "$DATABASE_ID" "$SUBDOMAIN" --workers-free --free-ai
npx --no-install wrangler deploy --dry-run -c wrangler.live.json
npx --no-install wrangler deploy -c wrangler.live.json
```

6. 在真实站点验证 TLS、桌面与手机注册、跨设备登录、账号隔离、每种应用一轮、退出失效和一次获准的真实模型问答。在控制台核对 CPU P99、错误、D1 行数与 AI 消耗，确认没有计费用量。超出指标立即停发邀请、停用 AI 或暂停服务，不升级。发布前后都不要把密钥或真实存档打包进代码。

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

核对迁移版本、账号数、存档版本、三项触发器和牌局记录。恢复后在重新开放前撤销所有旧会话、未完成验证、未用邀请，重新核对当日 AI 配额。用两个合成账号验证跨账号隔离及重登，确认无误再恢复入口。
