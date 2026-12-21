#!/usr/bin/env python3
"""调用 Token Plan 语音合成 API（DashScope WebSocket）将文本转为音频文件。

用法:
  python3 generate_speech.py --text "待合成文本" [--model qwen-audio-3.0-tts-plus]
                             [--voice longanhuan_v3.6] [--format mp3] [--sample-rate 24000]
                             [--output-dir .] [--output-name speech.mp3]

成功时最后一行输出: AUDIO_PATH=<绝对路径>
"""
import argparse
import os
import re
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from api_error import classify  # noqa: E402

try:
    import dashscope
    from dashscope.audio.tts_v2 import AudioFormat, SpeechSynthesizer
except ImportError:
    print("错误: 未安装 dashscope SDK，请先执行: pip install dashscope", file=sys.stderr)
    sys.exit(5)


def _patch_websocket_close() -> None:
    """修补 dashscope 1.27.x + websocket-client 1.9.x 的清理路径崩溃。

    websocket-client 1.9 里 WebSocketApp.close() 会无条件访问 self.sock.close_frame，
    而握手失败时 sock 是 None，于是抛出 AttributeError。dashscope 恰好在
    __cleanup_task() 里调 close()，这个 AttributeError 会把真正的错误
    （配额耗尽、密钥无效等）整个吃掉——用户只看到一句莫名其妙的
    "'NoneType' object has no attribute 'close_frame'"，完全无从下手。
    这里让 close() 在清理阶段容忍该错误，真实异常就能正常冒泡出来。
    """
    try:
        import websocket
    except ImportError:
        return
    app = getattr(websocket, "WebSocketApp", None)
    if app is None or getattr(app.close, "_qwen_patched", False):
        return
    original_close = app.close

    def safe_close(self, **kwargs):
        try:
            return original_close(self, **kwargs)
        except AttributeError:
            return None

    safe_close._qwen_patched = True
    app.close = safe_close


_patch_websocket_close()

# (format, sample_rate) -> AudioFormat 常量；不在表内的组合会直接报错，
# 因为 SDK 只支持这组离散组合，传错会导致服务端静默降级。
FORMATS = {
    ("mp3", 8000): AudioFormat.MP3_8000HZ_MONO_128KBPS,
    ("mp3", 16000): AudioFormat.MP3_16000HZ_MONO_128KBPS,
    ("mp3", 22050): AudioFormat.MP3_22050HZ_MONO_256KBPS,
    ("mp3", 24000): AudioFormat.MP3_24000HZ_MONO_256KBPS,
    ("mp3", 44100): AudioFormat.MP3_44100HZ_MONO_256KBPS,
    ("mp3", 48000): AudioFormat.MP3_48000HZ_MONO_256KBPS,
    ("wav", 8000): AudioFormat.WAV_8000HZ_MONO_16BIT,
    ("wav", 16000): AudioFormat.WAV_16000HZ_MONO_16BIT,
    ("wav", 22050): AudioFormat.WAV_22050HZ_MONO_16BIT,
    ("wav", 24000): AudioFormat.WAV_24000HZ_MONO_16BIT,
    ("wav", 44100): AudioFormat.WAV_44100HZ_MONO_16BIT,
    ("wav", 48000): AudioFormat.WAV_48000HZ_MONO_16BIT,
    ("pcm", 8000): AudioFormat.PCM_8000HZ_MONO_16BIT,
    ("pcm", 16000): AudioFormat.PCM_16000HZ_MONO_16BIT,
    ("pcm", 22050): AudioFormat.PCM_22050HZ_MONO_16BIT,
    ("pcm", 24000): AudioFormat.PCM_24000HZ_MONO_16BIT,
    ("pcm", 44100): AudioFormat.PCM_44100HZ_MONO_16BIT,
    ("pcm", 48000): AudioFormat.PCM_48000HZ_MONO_16BIT,
}


def resolve_token_plan_key() -> str | None:
    """挑出真正的 Token Plan 密钥（sk-sp- 前缀），而不是按变量名顺序取第一个。

    Claude Code 自己会把网关密钥写进 ANTHROPIC_AUTH_TOKEN，它和 Token Plan 套餐
    密钥是两把不同的钥匙。按顺序取值很容易拿网关密钥去调百炼，得到 401，
    而错误信息会把人引向"密钥过期"的错误方向。所以按前缀识别。
    与 resolve_key.sh 保持同一套逻辑。
    """
    candidates = [
        ("ANTHROPIC_AUTH_TOKEN", os.environ.get("ANTHROPIC_AUTH_TOKEN")),
        ("DASHSCOPE_API_KEY", os.environ.get("DASHSCOPE_API_KEY")),
        ("QWEN_API_KEY", os.environ.get("QWEN_API_KEY")),
    ]
    for _name, value in candidates:
        if value and value.startswith("sk-sp-"):
            return value
    for name, value in candidates:
        if value:
            print(
                f"警告: 未找到 sk-sp- 前缀的 Token Plan 密钥，回退使用 {name}"
                f"（前缀 {value[:6]}...）。若返回 401，请设置 DASHSCOPE_API_KEY=sk-sp-...",
                file=sys.stderr,
            )
            return value
    print(
        "错误: 未找到 API Key。请设置 Token Plan 套餐密钥（sk-sp- 前缀）:\n"
        "      export DASHSCOPE_API_KEY=sk-sp-...\n"
        "      注意 ANTHROPIC_AUTH_TOKEN 常被 Claude Code 用作网关密钥，不能调用本 API。",
        file=sys.stderr,
    )
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Token Plan 语音合成")
    parser.add_argument("--text", required=True, help="待合成文本")
    parser.add_argument("--model", default="qwen-audio-3.0-tts-plus", help="TTS 模型名")
    parser.add_argument("--voice", default="longanhuan_v3.6", help="音色")
    parser.add_argument("--format", default="mp3", choices=["mp3", "wav", "pcm"], help="音频格式")
    parser.add_argument("--sample-rate", type=int, default=24000, help="采样率 (Hz)")
    parser.add_argument("--output-dir", default=".", help="输出目录")
    parser.add_argument("--output-name", default="", help="输出文件名（默认带时间戳）")
    args = parser.parse_args()

    token = resolve_token_plan_key()
    if not token:
        sys.exit(3)

    audio_format = FORMATS.get((args.format, args.sample_rate))
    if audio_format is None:
        supported = ", ".join(f"{f}/{r}" for (f, r) in sorted(FORMATS))
        print(
            f"错误: 不支持的格式/采样率组合 {args.format}/{args.sample_rate}。支持: {supported}",
            file=sys.stderr,
        )
        sys.exit(2)

    dashscope.api_key = token
    dashscope.base_websocket_api_url = (
        "wss://token-plan.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference"
    )

    synthesizer = SpeechSynthesizer(model=args.model, voice=args.voice, format=audio_format)
    try:
        audio = synthesizer.call(args.text)
    except Exception as exc:  # SDK 会抛 RequestFailure 等多种类型，统一翻译
        detail = str(exc)
        name_match = re.search(r"error_name:\s*([\w.]+)", detail)
        msg_match = re.search(r"error_message:\s*(.*)", detail)
        code = name_match.group(1) if name_match else type(exc).__name__
        message = msg_match.group(1).strip() if msg_match else detail
        exit_code, explanation = classify(code, message)
        print("[语音合成] 生成失败", file=sys.stderr)
        print(explanation, file=sys.stderr)
        sys.exit(exit_code)

    if not audio:
        print(
            "错误: 语音合成未返回音频数据。常见原因是模型名或音色无效——"
            f"当前 model={args.model} voice={args.voice}，请核对后重试。",
            file=sys.stderr,
        )
        sys.exit(1)

    os.makedirs(args.output_dir, exist_ok=True)
    ext = {"mp3": "mp3", "wav": "wav", "pcm": "pcm"}[args.format]
    name = args.output_name or f"speech_{datetime.now().strftime('%Y%m%d_%H%M%S')}.{ext}"
    path = os.path.join(args.output_dir, name)
    with open(path, "wb") as f:
        f.write(audio)
    print(f"音频已保存: {path}")
    print(f"AUDIO_PATH={os.path.abspath(path)}")


if __name__ == "__main__":
    main()
