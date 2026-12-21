# 角色档案|谢惊澜(冷艳女将军)

> 用途:古风 AI 短剧女主角设定档案。所有后续生图/视频提示词必须引用本档案中的"一致性锚点",禁止随意改动锚点字段。
> 版本:v1.0(2026-08-10)

## 一、基本设定

| 字段 | 设定 |
|---|---|
| 姓名 | 谢惊澜(Xie Jinglan) |
| 身份 | 镇北大将军,朝廷唯一女帅 |
| 年龄感 | 26 岁左右 |
| 气质关键词 | 冷艳、凌厉、克制、生人勿近、久居上位 |
| 性格底色 | 外冷内韧,寡言,眼神比刀锋更先出鞘 |

## 二、一致性锚点(生图必带,不可改)

以下 10 项是跨镜头识别该角色的"指纹",任何提示词都要完整保留:

1. **脸型**:鹅蛋脸偏瓜子脸,下颌线清晰利落
2. **眉眼**:剑眉微挑;丹凤眼,眼尾上扬,眼神冷冽;深棕近黑瞳色
3. **标志伤疤**:左眉尾一道约 1cm 的浅色旧疤(关键识别点)
4. **唇**:薄唇,正红唇色,唇线冷硬
5. **肤色**:冷白皮
6. **发型**:乌黑长直发束成高马尾,额前干净无碎发;冷银色鎏金发冠束发,冠后垂一缕红缨
7. **身形**:约 175cm,高挑挺拔,肩背笔直,英气体态
8. **主甲胄**:玄黑色山纹铁甲鎏银,兽首吞肩甲;内衬暗红交领窄袖武袍;玄铁腰带悬虎符
9. **大氅**:暗红色大氅,内衬玄黑
10. **佩剑**:名"霜鸣",黑鞘嵌银纹长剑,始终悬于左腰

## 三、标准色板(调色一致性)

| 部位 | 颜色 | 色值参考 |
|---|---|---|
| 甲胄主色 | 玄黑 | #1C1C22 |
| 甲片鎏银 | 冷银 | #C6CCD4 |
| 大氅/内袍 | 暗红 | #7A1F2B |
| 发冠/虎符点缀 | 鎏金 | #B98A3C |
| 发色 | 乌黑 | #0E0E10 |
| 唇色 | 正红 | #A3242E |

## 四、英文角色描述块(Character Anchor,直接复制进任何生图提示词)

```text
Xie Jinglan, a 26-year-old cold and stunningly beautiful ancient Chinese female general, oval face with sharp jawline, upswept sword-shaped eyebrows, phoenix eyes with cold piercing gaze, dark brown eyes, a small pale 1cm old scar at the tail of her left eyebrow, thin red lips, fair cool-toned skin, long jet-black hair tied in a high ponytail with a silver-gold warrior hair crown and a red tassel, no loose bangs, tall (175cm) upright soldier posture, wearing black mountain-pattern lamellar armor with silver trim and beast-head pauldrons, dark red crossed-collar narrow-sleeve robe underneath, black iron belt with a tiger tally, dark red war cloak, a long sword named Shuangming with black scabbard and silver inlay hanging on her left hip
```

> 简写触发词(适合 LoRA / 需要短提示词的场景):`XieJinglan, cold female general, black-silver lamellar armor, dark red cloak, high ponytail, scar on left eyebrow tail`

## 五、后续复用规则

1. **每张新图** = 上面的 Character Anchor + 当次的镜头/动作/场景描述。
2. **换装场景**(便服、婚服、囚服等):保留第 1~7 条锚点(脸、疤、发型、身形),只替换服装段落,并注明"same face as character sheet"。
3. **一致性手段**(按可用工具选择):
   - Midjourney:先生成三视图定稿,之后所有图用 `--cref <三视图URL> --cw 100`(换装用 `--cw 0~30`);风格统一加 `--sref`。
   - Stable Diffusion / ComfyUI:用三视图训练 LoRA(触发词 `XieJinglan`),或使用 IPAdapter FaceID / InstantID 挂定稿正面脸。
   - GPT-image / 即梦 / 可灵等多模态:每次上传三视图定稿作参考图,提示词写 "keep the exact same character as the reference sheet"。
4. **验收自检**:每张产出图核对 3 处——左眉尾疤、高马尾+红缨发冠、左腰黑鞘银纹剑。任一缺失即重roll。
5. 锚点如需修改,必须升级版本号并重新生成三视图定稿,旧图作废。

## 六、剧用扩展位(可选,不影响一致性)

- 表情库:冷眼睥睨 / 阵前怒目 / 雪中垂眸 / 罕见浅笑(唇角 3 分)
- 常用道具:虎符、军报竹简、白羽令箭、缰绳
- 备选造型:玄色劲装便服(夜行)、素白中衣(养伤)、绯色官袍(面圣)——均沿用同一张脸与发色,发型可放下半披
