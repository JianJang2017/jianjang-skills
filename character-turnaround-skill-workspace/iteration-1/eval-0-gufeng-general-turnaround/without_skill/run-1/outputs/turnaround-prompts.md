# 三视图设定图|生图提示词(谢惊澜 · 冷艳女将军)

> 目标:一张图内呈现同一角色的正面/侧面/背面全身像,作为后续所有镜头的一致性参考图(character sheet)。
> 建议画幅:横版 21:9 或 16:9;三视图务必同一张图生成,保证三个视角同源。

---

## 1. 主提示词(英文,通用版 — Midjourney / SDXL / 即梦 / GPT-image 均可用)

```text
Character turnaround reference sheet, three views of the exact same character: front view, left side profile view, back view, full body head-to-toe, standing straight in identical neutral A-pose, arms relaxed at sides, evenly spaced on one row.

Character: Xie Jinglan, a 26-year-old cold and stunningly beautiful ancient Chinese female general, oval face with sharp jawline, upswept sword-shaped eyebrows, phoenix eyes with cold piercing gaze, dark brown eyes, a small pale 1cm old scar at the tail of her left eyebrow, thin red lips, fair cool-toned skin, long jet-black hair tied in a high ponytail with a silver-gold warrior hair crown and a red tassel, no loose bangs, tall (175cm) upright soldier posture.

Costume: black mountain-pattern lamellar armor (#1C1C22) with cold-silver trim (#C6CCD4), beast-head pauldrons, dark red (#7A1F2B) crossed-collar narrow-sleeve robe underneath, black iron belt with a gilded tiger tally, dark red war cloak, long sword "Shuangming" with black scabbard and silver inlay hanging on her left hip, black leather boots.

Style: ancient Chinese wuxia drama concept art, cinematic guofeng style, ultra-detailed armor texture, consistent character design across all three views, same face, same height, same outfit, same proportions in every view, clean plain light-gray studio background, soft even studio lighting, no shadows on background, character design sheet layout, 8k, masterpiece
```

**负向提示词(SD 系列使用):**

```text
inconsistent character, different faces, different outfits between views, extra limbs, extra fingers, deformed hands, asymmetric armor errors, loose bangs, smiling, modern clothing, text, watermark, logo, cropped body, multiple characters overlapping, low quality, blurry
```

---

## 2. 各工具参数建议

| 工具 | 用法 |
|---|---|
| Midjourney v6+ | 主提示词 + `--ar 21:9 --style raw --v 6.1`;定稿后记录该图 URL 作为全剧 `--cref` 锚图 |
| SDXL / ComfyUI | 主+负向提示词,分辨率 1792x768;可加 `charturnerv2` 类 embedding 强化三视图排版;定稿后用三视图裁切训练 LoRA(触发词 `XieJinglan`) |
| 即梦 / 可灵 / 混元 | 直接用主提示词(也可用下方中文版);画幅选 21:9 |
| GPT-image / Gemini | 主提示词开头补一句 "Generate a single wide image containing all three views." |

---

## 3. 中文版主提示词(国产模型备用)

```text
角色三视图设定图,同一角色的正面、左侧面、背面全身站立像,三个视角并排一行,姿势统一为自然直立、双臂垂放。
角色:谢惊澜,26岁冷艳古风女将军,鹅蛋脸下颌线利落,剑眉微挑,丹凤眼眼神冷冽,深棕近黑瞳色,左眉尾一道1厘米浅色旧疤,薄唇正红,冷白皮;乌黑长发束高马尾,冷银鎏金发冠垂红缨,额前无碎发;身高175cm,军人体态挺拔。
服装:玄黑山纹铁甲鎏银边,兽首吞肩甲,内衬暗红交领窄袖武袍,玄铁腰带悬鎏金虎符,暗红大氅,左腰悬黑鞘银纹长剑"霜鸣",黑色战靴。
风格:古风武侠电影概念设定图,甲胄细节精致,三视角同一人同一身高同一服装,浅灰纯色摄影棚背景,均匀柔光,角色设定图排版,超高清,杰作。
```

---

## 4. 补充设定图提示词(可选,进一步锁一致性)

**4.1 头部特写四分格(锁脸用):**

```text
Head close-up sheet of the exact same character Xie Jinglan (cold female general, phoenix eyes, scar at left eyebrow tail, high ponytail with silver-gold crown and red tassel): four panels in one image — front face, 3/4 left face, left profile, back of head; identical face and hairstyle in all panels, neutral cold expression, plain light-gray background, character design sheet, ultra-detailed skin and hair, 8k
```

**4.2 表情设定图(拍剧备用):**

```text
Expression sheet of the exact same character Xie Jinglan, six panels: cold indifferent stare, battlefield fury, slight disdainful smirk, rare faint smile, lowered eyes in falling snow, wounded gritted teeth; identical face, hairstyle and armor collar in every panel, plain light-gray background, character design sheet, 8k
```

---

## 5. 使用流程(重要)

1. 用第 1 节提示词反复 roll,直到得到一张"三个视角确实是同一人"的定稿(自检:左眉尾疤 / 高马尾红缨发冠 / 左腰佩剑,三视角均在)。
2. 定稿图存档并命名 `xiejinglan-turnaround-v1.png`,今后它就是全剧的角色锚图。
3. 之后所有剧情镜头:`角色档案里的 Character Anchor 段 + 当次镜头描述`,并按工具挂上锚图(--cref / IPAdapter / 参考图上传)。
4. 换装、换发型时只改对应段落,脸部与伤疤描述永远不动。

角色锚点详情见同目录 `character-profile-xie-jinglan.md`。
