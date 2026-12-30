# 霜线疾降 · Frostline

## 原创视觉与使用范围

以下内容均为本作新绘制的图形或由本作代码生成。可随本游戏的个人版和社区版一同打包、展示和维护，无外部美术素材或付费授权依赖。未为整个项目另设开源许可。

| 文件 | 内容 |
| --- | --- |
| Plate.vue | 海报原画、手绘字形、运动员及装备、日轮、松林、雪峰和喷雪，均为内嵌 SVG 路径 |
| athlete.ts | Blender 制作的原创选手两档网格，包含头盔、镜片、风帽、缝线、手套、雪杖、卡扣、靴和板 |
| rider.ts、motion.ts | 双腿逆运动学、15 骨蒙皮、接触偏转、起跳、翻转与落地缓冲 |
| tests/frostline/atelier | 运动员网格和装备的原创 Blender 脚本 |
| alpine.ts | 三组山脊剖面、雾层和天空着色器 |
| trail.ts、terrain.ts、pisteBatch.ts | 虚构赛道、高程、林木与岩壁、旗门、跳台，程序生成的压雪纹理和接触阴影 |
| powder.ts | 雪痕、飞溅粒子和雪崩云团 |
| Frostline.vue、frostline.css | 菜单、转向标识、比赛与结算界面，采用系统字体 |

不包含录音、音乐、外部字体、航拍或现实地图。音效复用宿主内置的短时 Web Audio 合成效果。游戏运行不请求外部内容，不需要在线推理或单独的游戏服务器。

## 选手资产

在项目根目录以 Blender 4.3 运行以下命令可以重新生成选手。游戏已随附烘焙数据，部署、构建和运行均无需安装 Blender。

```sh
blender -b --factory-startup --python-exit-code 1 -P frontend/tests/frostline/atelier/sculpt.py
```

输出为模块内的 athlete.ts 和本地 .tools/atelier 下两档带骨架的 GLB。游戏直接读取相同骨架绑定姿势下的网格。每顶点最多两根骨骼，坐标精度 0.25 毫米，包含平滑法线、颜色和光泽。流畅档 3,612 个三角面，高画质 12,082 个三角面，角色均为单次绘制。服装与装备由截面、曲线和权重生成，未引入外部模型或纹理。

## 运行依赖与移植

沿用宿主的 Vue 3、Three.js 和街机公共组件。宿主负责为 frostline 提供独立的 useProfile 存储槽，并提供 useArcade、SaveNotice。访客与个人进度使用各自的存储适配器。只在设置变动、装备升级和比赛结算时保存，赛中退出会放弃本轮。重新进入默认选择第一道，成绩和解锁保留。每道分两种难度记录最快五次用时和最高分。

三条雪道各有完赛、过门、限时翻转三枚徽章。第二道要求首道完赛且通过至少 65% 的旗门。第三道要求第二道也达成 65% 过门目标，且前两道至少一次在时限内完成两次翻转并冲线。任一难度可获徽章。

使用既有 MIT 许可的 Vue 3 和 Three.js 0.180.0，未引入新依赖。分发包需保留运行依赖的许可声明。

The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

The MIT License (MIT)

Copyright (c) 2018-present, Yuxi (Evan) You

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
