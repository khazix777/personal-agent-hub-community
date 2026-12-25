# Personal Agent Hub 社区版

在同一台电脑上用不同账号玩德州扑克、合约桥牌和练习日语。牌局、虚拟筹码和学习进度按账号保存在本机。装好依赖后可断网使用。

## 在线好友版

收到站点维护者给的网址和邀请码（个人或共享）后，直接在手机或电脑的浏览器打开。注册时请保存可同步的通行密钥，换设备时使用同一把密钥。云端账号和本机账号各自独立。虚拟筹码不能兑换或充值。免费云模型仅在手动提问时使用，额度有限。

维护者可按[部署和验收指南](hosted/README.md)单独构建在线版。下方步骤仅供想在自己电脑离线运行的朋友使用。

## Windows 快速开始

安装 Git 和 Node.js 24（含 npm），在 PowerShell 中运行以下命令。

```powershell
git clone --branch main https://github.com/khazix777/personal-agent-hub-community.git
Set-Location personal-agent-hub-community
```

按[安装指南](docs/windows-setup.md)核对 uv 0.13.9 并放到项目的 `.tools\uv.exe`。然后在根目录依次运行以下两条命令。

```powershell
npm install
npm start
```

看到就绪提示后，打开[本机首页](http://127.0.0.1:5173/)，点「注册账号」。普通账号可直接使用所有三款应用，无需初始化管理员。

| 应用 | 从「进入应用中心」开始 |
| --- | --- |
| 德州扑克 | 在三间本地牌室旁观、入座，或进入原五人桌和电脑对局。使用虚拟筹码。 |
| 合约桥牌 | [选座并发第一副](docs/bridge.md)，在「新手玩法」查看规则。牌局自动保存，可逐墩复盘。 |
| 日语学习馆 | 在词句库里翻卡、收藏，练习读音或释义。换账号后各自保留进度。 |

从顶部进入[AI 模型设置](docs/ai.md)。免费本地 AI 可用 Ollama 在本机单次问答，无需厂商账号，首次需自行安装运行器、关闭云功能并下载模型。也可以为每个本机账号单独授权自己的 ChatGPT 套餐，默认未连接。使用套餐可能消耗已有 credits。公司付费账号请先确认允许使用。由旧版本更新后，按启动器提示运行一次 `npm install` 同步依赖。

以后在项目根目录用 `npm start` 拉取更新并启动，断网时用 `npm run start:offline`。停服、依赖变更和个人存档迁移请看[Windows 指南](docs/windows-setup.md)。请勿分享数据目录和备份，或把服务端口开放到网络。
