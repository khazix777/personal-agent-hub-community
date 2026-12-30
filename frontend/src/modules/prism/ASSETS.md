# 星炉对决的美术与许可

下表只覆盖本游戏制作的美术与生成工具。原画、人物造型、武器、场景、动作和特效均为本项目原创，可以随本游戏的个人版及社区版分发、修改与重新构建。本目录没有引入其他游戏的角色、关卡、贴图、标识或录音。宿主项目的代码与依赖仍按各自许可处理。

| 文件 | 来源和使用 |
| --- | --- |
| `crest.svg`、`Cover.vue` | 手绘赤翎面甲与天阙封面构图 |
| `forge.svg` | 程序化矢量原画，包含蚀日星盘、天阙、山体、瀑布和铸星地台 |
| `relics.ts`、`Relic.vue` | 六组原创星器的切面路径、鎏金刻线与轮廓 |
| `tests/prism/sculpt` | 手工设计的脸型、发束、发冠、五官、衣甲、武器和骨架。Blender 将程序化网格、顶点色和关节动画导出为 GLB |
| `figure0.webp` 至 `figure4.webp`、`frames.json` | 用 Three.js 离线正交渲染的透明动作图集与落脚点，每套 70 帧，按非透明边界裁切 |
| `portraits.webp`、`faces.webp` | 同一组模型渲染的三张高清全身像和五张特写，用于备战、职业选择和对阵栏 |
| `animation.ts`、`render.ts` | 按位移播放步伐，按出招进度对齐接触帧。近距离展开双方站位并同步射程指示，绘制打击弧光、闪避残像与粒子 |

## 角色重建与检查

在前端目录执行下列命令。游戏运行时只使用烘焙图集和 Canvas 2D，不需要 Blender、WebGL 或外部资源。重建时使用 Blender 4.3.2、项目已有的开发依赖及 Chromium。可通过 `HUB_CHROMIUM` 指向已安装的浏览器。输出目录可以替换为任意独立的本地构建目录。

```sh
blender -b --factory-startup -t 4 --python-exit-code 1 -P tests/prism/sculpt/forge.py -- build/prism/actors 01234
node tests/prism/bake.mjs build/prism/actors build/prism/review 01234 proof
node tests/prism/bake.mjs build/prism/actors build/prism/sheets 01234 bake
blender -b --factory-startup --python-exit-code 1 -P tests/prism/sculpt/check_mesh.py
```

- `geo.py` 定义曲面与色带，`visage.py` 绘制头面和发饰，`raiment.py` 制作衣甲，`armour.py` 制作四肢与武器，`motion.py` 给出动作与双段逆向运动学。角色编号依次为赤翎、潮卫、弧弦、影镰、日蚀神王。
- GLB 的 Combat 动画按 24 FPS 保存。第 1–6 帧待机，7–16 帧行走，17–28 帧普攻，29–42 帧技能，43–46 帧格挡，47–55 帧闪避，56–62 帧受击，63–70 帧倒地。第 23、36 帧对应出招进度 58%。播放时按每段动作的实际时长采样。
- `proof` 导出正面、游戏镜头、侧面、背面、动作样张和面部特写。`cast` 可单独渲染五张全身像。`bake` 生成五张战斗图集、两张立绘图集和帧表。检查后将这八个文件一起替换到本模块。
- 使用项目 Python 环境执行 `tests/prism/sculpt/test_motion.py` 检查步幅、足底、肘膝方向、持握与动作衔接。`check_mesh.py` 检查各关键帧、两种中点采样的骨架、主要网格接触和地面高度。检查不覆盖所有发丝、衣料交叠、跨动作插值与对手接触。

五套骨架的 4,840 个姿态样本覆盖步幅、骨长和关节方向。另用 Blender 检查 1,000 个网格姿态，未检出武器或弓弦与颅骨、躯干、腿足相交。实际游戏直接使用 350 个烘焙帧。外部工具若播放 GLB 并自行插值，个别动作可能与烘焙结果不同，例如赤翎冲刺中点的理论腕端与拳心最大相距约 66 毫米，护腕与手套仍相接。

模型渲染工具使用项目已有的 Three.js 0.180.0（MIT），图集不含该库的代码。Vue 和 Vue Router 沿用宿主依赖。使用系统字体与宿主已有的 Web Audio 短音效，不嵌入字体、音频、音乐或外部资源。

## 操作及存档

- A/D 行走，J 普攻，K 职业技，L 符核，I 格挡，空格闪避，U 接力，P 或 Esc 暂停。触屏使用对应按钮。职业技破防，普通攻击与符核可以精准格挡。五秒内叠加不同元素触发额外效果。
- 首胜、重赛和兑换均为确定性规则。星器可升三阶，星尘与碎片只能在游戏内使用。
- 进度通过宿主的 `useProfile('prism', fresh, parse)` 读写，保存装配与结算后的战绩，不写入每帧状态。单人和接力分别记录关卡，装备与材料共用。访客在同一浏览器内建议只开一个游戏标签页。
- 运行 `node --experimental-strip-types --test tests/prism/*.test.mjs` 可验证即时战斗、合成与存读档规则。
