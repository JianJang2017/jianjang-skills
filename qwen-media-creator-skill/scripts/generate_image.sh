#!/usr/bin/env bash
# 调用 Token Plan 文生图 API 生成图片并下载到本地。
# 用法:
#   generate_image.sh --prompt "描述文字" [--model qwen-image-3.0-pro] [--size "1024*1024"]
#                     [--output-dir .] [--output-name photo.png]
# 成功时最后一行输出: IMAGE_PATH=<绝对路径>
set -euo pipefail

MODEL="qwen-image-3.0-pro"
SIZE="1024*1024"
OUTPUT_DIR="."
OUTPUT_NAME=""
PROMPT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prompt) PROMPT="$2"; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    --size) SIZE="$2"; shift 2 ;;
    --output-dir) OUTPUT_DIR="$2"; shift 2 ;;
    --output-name) OUTPUT_NAME="$2"; shift 2 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROMPT" ]]; then
  echo "错误: 必须通过 --prompt 提供图片描述" >&2; exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=resolve_key.sh
source "$SCRIPT_DIR/resolve_key.sh"
resolve_token_plan_key || exit 3

API_URL="https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation"

# 用 python3 构造 JSON，避免 prompt 中的引号/换行破坏请求体
BODY=$(python3 - "$PROMPT" "$MODEL" "$SIZE" <<'EOF'
import json, sys
prompt, model, size = sys.argv[1], sys.argv[2], sys.argv[3]
print(json.dumps({
    "model": model,
    "input": {"messages": [{"role": "user", "content": [{"text": prompt}]}]},
    "parameters": {"size": size},
}, ensure_ascii=False))
EOF
)

RESPONSE=$(curl -s --max-time 300 -X POST "$API_URL" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "$BODY")

# 先做错误分类（配额/权限/密钥各有不同的下一步），再尝试提取 URL
python3 "$SCRIPT_DIR/api_error.py" "$RESPONSE" "文生图 model=$MODEL" || exit $?

IMAGE_URL=$(python3 - "$RESPONSE" <<'EOF'
import json, sys
resp = json.loads(sys.argv[1])
try:
    for item in resp["output"]["choices"][0]["message"]["content"]:
        if isinstance(item, dict) and item.get("image"):
            print(item["image"]); sys.exit(0)
except (KeyError, IndexError, TypeError):
    pass
print(f"无法从响应中提取图片 URL: {json.dumps(resp, ensure_ascii=False)[:500]}", file=sys.stderr)
sys.exit(1)
EOF
)

mkdir -p "$OUTPUT_DIR"
[[ -n "$OUTPUT_NAME" ]] || OUTPUT_NAME="generated_$(date +%Y%m%d_%H%M%S).png"
OUTPUT_PATH="$OUTPUT_DIR/$OUTPUT_NAME"

curl -sS --fail --max-time 300 -o "$OUTPUT_PATH" "$IMAGE_URL" || {
  echo "错误: 图片下载失败（URL 可能已过期，签名 URL 通常仅短时有效）。请重新生成。" >&2
  rm -f "$OUTPUT_PATH"
  exit 1
}

# 校验落盘的确实是图片：签名 URL 过期时服务端会返回 XML/HTML 错误页，
# 若不校验就会得到一个扩展名是 .png、内容是报错文本的文件，用户很难发现。
python3 - "$OUTPUT_PATH" <<'EOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
head = p.read_bytes()[:12]
sigs = (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a")
ok = head.startswith(sigs) or (head[:4] == b"RIFF" and head[8:12] == b"WEBP")
if not ok or p.stat().st_size < 1024:
    print(f"错误: 下载的文件不是有效图片（{p.stat().st_size} 字节，头部 {head[:8]!r}）。", file=sys.stderr)
    print(f"内容预览: {p.read_bytes()[:200]!r}", file=sys.stderr)
    p.unlink(missing_ok=True)
    sys.exit(1)
print(f"图片已下载: {p} ({p.stat().st_size // 1024} KB)")
EOF

echo "IMAGE_PATH=$(cd "$(dirname "$OUTPUT_PATH")" && pwd)/$(basename "$OUTPUT_PATH")"
