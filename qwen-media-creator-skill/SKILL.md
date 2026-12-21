---
name: qwen-media-creator-skill
description: 调用千问/通义 Token Plan 多模态生成 API（阿里云百炼 token-plan 端点）生成图片、视频和语音。支持文生图（qwen-image-2.0、wan2.7-image 等）、文生视频（happyhorse 系列，异步任务轮询）、语音合成/文字转语音（qwen-audio TTS，可选音色）。只要用户要求"画一张图"、"生成图片"、"文生图"、"生成视频"、"文生视频"、"做个短视频"、"把这段文字转成语音"、"语音合成"、"TTS"、"朗读这段话"，或提到 qwen-image、wan2.7、happyhorse、qwen-audio、Token Plan、千问平台生图/生视频时，都应使用本技能。除非用户明确指定了其他生成后端（如 codex、gemini、midjourney、即梦），否则默认走本技能的 Token Plan API。
version: 1.0.0
---

# Qwen Media Creator

通过千问 AI 平台 Token Plan 套餐端点生成三类媒体：图片、视频、语音。本技能已把三种调用的完整流程（构造请求、鉴权、异步轮询、下载落盘）封装成脚本，直接调用即可，不要手写 curl 或 Python 去重新实现。

## 前置条件：API Key

所有脚本按以下顺序读取密钥：`ANTHROPIC_AUTH_TOKEN` → `DASHSCOPE_API_KEY`。Token Plan 套餐密钥以 `sk-sp-` 前缀开头。

开始任何生成任务前，先快速检查密钥是否就位：

```bash
[ -n "${ANTHROPIC_AUTH_TOKEN:-${DASHSCOPE_API_KEY:-}}" ] && echo "OK" || echo "MISSING"
```

如果缺失，停下来告诉用户需要配置密钥（`export ANTHROPIC_AUTH_TOKEN=sk-sp-...`），不要瞎猜密钥或改用其他服务。

## 选择能力

| 用户需求 | 用什么 | 耗时 |
|---------|--------|------|
| 画图 / 生成图片 / 海报 / 插画 | `scripts/generate_image.sh` | 秒级 |
| 生成视频 / 做个短片 | `scripts/generate_video.sh` | 1–10 分钟（异步） |
| 文字转语音 / 朗读 / 配音 | `scripts/generate_speech.py` | 秒级 |

用户一次可能要多种（比如"配一段解说词的短片"），分别调用即可。

## 文生图

```bash
bash scripts/generate_image.sh --prompt "图片描述" [--model 模型名] [--size "1024*1024"] \
  [--output-dir 目录] [--output-name 文件名.png]
```

- **model** 默认 `qwen-image-2.0`；常用模型还有 `qwen-image-2.0-pro`、`wan2.7-image`、`wan2.7-image-pro`，完整列表以千问 AI 平台模型列表为准。
- **size** 默认 `"1024*1024"`（注意是星号分隔的字符串）。
- 成功后最后一行输出 `IMAGE_PATH=<绝对路径>`。

**Prompt 建议**：用户的原始描述往往很短，生成前可以在保留原意的前提下补充风格、光影、构图等细节（如"雨夜街头，霓虹灯倒影，赛博朋克风格，电影感光影"），但如果用户已经写得很详细就原样使用。

## 文生视频

```bash
bash scripts/generate_video.sh --prompt "视频描述" [--model 模型名] [--resolution 720P] \
  [--ratio 16:9] [--duration 5] [--output-dir 目录] [--output-name 文件名.mp4] [--max-wait 900]
```

- **model** 默认 `happyhorse-1.1-t2v`（文生视频）。
- **resolution** 默认 `720P`；**ratio** 默认 `16:9`；**duration** 单位秒，默认 `5`。
- 这是异步接口：脚本内部完成"提交任务 → 每 15 秒轮询 → 下载视频"全流程。视频生成通常要 1–10 分钟，**执行前先告诉用户预计需要等待**，然后用足够长的超时运行（Bash 超时建议设到 600000ms），中途不要中断。
- 成功后最后一行输出 `VIDEO_PATH=<绝对路径>`。

## 语音合成

依赖 DashScope SDK（脚本会自动检测，缺失时提示安装）：`pip install dashscope`

```bash
python3 scripts/generate_speech.py --text "待合成文本" [--model 模型名] [--voice 音色] \
  [--format mp3] [--sample-rate 24000] [--output-dir 目录] [--output-name 文件名.mp3]
```

- **model** 默认 `qwen-audio-3.0-tts-plus`；**voice** 默认 `longanhuan_v3.6`，用户可指定其他音色（如 `longxiaochun`）。
- **format/sample-rate** 支持 mp3 / wav / pcm 与 8000–48000 的常用采样率组合，其他组合脚本会报错并列出支持列表。
- 成功后最后一行输出 `AUDIO_PATH=<绝对路径>`。

## 模型名纪律（重要）

如果用户明确指定了模型（如"用 wan2.7-image 画"、"模型=happyhorse-1.1-r2v"），**必须原样使用用户指定的模型名**，即使你不确定它是否存在——回退到默认模型会让用户拿到错误的结果且难以察觉。只有用户完全没提模型时才用默认值。拼写也原样保留，不要自作主张纠正大小写或版本号。

## 收尾

生成完成后向用户展示文件的**绝对路径**。图片可以直接展示；音视频给出路径和简要说明（时长/尺寸等已知信息）。文件默认保存在当前工作目录，用户指定了输出位置就按其要求传 `--output-dir`。

## 排错

| 现象 | 原因与处理 |
|------|-----------|
| `InvalidApiKey` / 401 | 密钥无效或不是 Token Plan 套餐密钥（应为 `sk-sp-` 前缀），请用户核对 |
| `Throttling` / 限流 | 等待约 30 秒后重试一次；仍失败则告知用户 |
| 视频任务 `FAILED` | 脚本会打印完整响应；常见是 prompt 触发安全审核，换个描述重试 |
| 轮询超时（退出码 4） | 任务可能仍在跑，用响应里提示的 `GET .../tasks/<task_id>` 查询 |
| TTS 报 `未安装 dashscope` | 执行 `pip install dashscope` 后重试 |
| 参数校验错误（如 size 不支持） | 按错误信息调整参数，常见合法 size 有 `1024*1024`、`1328*1328`、`1664*928`、`928*1664` |
