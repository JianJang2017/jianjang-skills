#!/usr/bin/env python3
"""把百炼 / Token Plan 的错误码翻译成可执行的下一步。

单独抽出来是因为三个脚本会撞上同一批错误，而这些错误码的字面意思常常会把人
带偏：配额耗尽返回的 Throttling.* 看着像"限流，重试就好"，实际上重试到下周
都不会好；网关密钥调百炼返回 InvalidApiKey，看着像"密钥过期"，实际上是拿错了
钥匙。把判断写在一处，三个脚本的排错口径就一致。
"""
from __future__ import annotations

import json
import re
import sys

# 退出码约定，调用方（含 SKILL.md 排错表）依赖这套语义：
#   1 通用失败  2 参数错误  3 缺密钥  4 轮询超时
#   5 缺依赖    6 配额耗尽  7 模型无权限  8 密钥无效
EXIT_GENERIC = 1
EXIT_QUOTA = 6
EXIT_UNPURCHASED = 7
EXIT_BAD_KEY = 8


def classify(code: str, message: str) -> tuple[int, str]:
    """返回 (退出码, 给用户看的解释)。"""
    code = code or ""
    message = message or ""

    if "AllocationQuota" in code or "quota has been exhausted" in message:
        reset = ""
        m = re.search(r"reset at ([0-9:\- ]+UTC)", message)
        if m:
            reset = f"，额度重置时间：{m.group(1)}"
        return EXIT_QUOTA, (
            f"Token Plan 套餐额度已用尽{reset}。\n"
            "这不是限流，重试不会成功——需要等额度重置或升级套餐后再生成。"
        )

    if "Unpurchased" in code or "eligible for using the model" in message:
        return EXIT_UNPURCHASED, (
            "当前密钥没有这个模型的权限（AccessDenied.Unpurchased）。\n"
            "换一个同类模型重试即可，例如图片用 qwen-image-3.0-pro / wan2.7-image，\n"
            "或到千问 AI 平台确认套餐包含哪些模型。"
        )

    if "InvalidApiKey" in code or "Invalid API-key" in message:
        return EXIT_BAD_KEY, (
            "密钥无效（InvalidApiKey）。最常见的原因不是密钥过期，而是拿错了钥匙：\n"
            "Claude Code 会把网关密钥写进 ANTHROPIC_AUTH_TOKEN，它不能调用本 API。\n"
            "请确认使用的是 sk-sp- 前缀的 Token Plan 套餐密钥，例如 export DASHSCOPE_API_KEY=sk-sp-..."
        )

    if "Throttling" in code:
        return EXIT_GENERIC, "触发限流，等约 30 秒后重试一次；仍失败请稍后再试。"

    if "DataInspection" in code or "content" in message.lower() and "policy" in message.lower():
        return EXIT_GENERIC, "prompt 触发了内容安全审核，换一种描述重试。"

    return EXIT_GENERIC, f"API 错误: code={code} message={message}"


def fail_from_response(resp: dict, context: str = "") -> None:
    """若响应含错误则打印解释并退出；否则原样返回。

    错误码有两处可能：同步接口放在顶层 code/message，异步任务失败则放在
    output.code/output.message，两处都要看。
    """
    output = resp.get("output") or {}
    if not isinstance(output, dict):
        output = {}
    code = resp.get("code") or output.get("code")
    message = resp.get("message") or output.get("message") or ""
    if not code:
        return
    exit_code, explanation = classify(str(code), str(message))
    if context:
        print(f"[{context}] 生成失败", file=sys.stderr)
    print(explanation, file=sys.stderr)
    rid = resp.get("request_id")
    if rid:
        print(f"request_id: {rid}", file=sys.stderr)
    sys.exit(exit_code)


if __name__ == "__main__":
    # 供 shell 脚本调用: python3 api_error.py '<json>' [context]
    raw = sys.argv[1] if len(sys.argv) > 1 else "{}"
    ctx = sys.argv[2] if len(sys.argv) > 2 else ""
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        print(f"无法解析 API 响应: {raw[:300]}", file=sys.stderr)
        sys.exit(EXIT_GENERIC)
    if not isinstance(parsed, dict):
        print(f"意外的 API 响应结构: {raw[:300]}", file=sys.stderr)
        sys.exit(EXIT_GENERIC)
    fail_from_response(parsed, ctx)
