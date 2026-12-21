#!/usr/bin/env bash
# 调用 Token Plan 文生视频 API：提交异步任务 → 轮询状态 → 下载视频。
# 用法:
#   generate_video.sh --prompt "描述文字" [--model happyhorse-1.1-t2v] [--resolution 720P]
#                     [--ratio 16:9] [--duration 5] [--output-dir .] [--output-name video.mp4]
#                     [--max-wait 900]
# 成功时最后一行输出: VIDEO_PATH=<绝对路径>
set -euo pipefail

MODEL="happyhorse-1.1-t2v"
RESOLUTION="720P"
RATIO="16:9"
DURATION=5
OUTPUT_DIR="."
OUTPUT_NAME=""
MAX_WAIT=900
PROMPT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prompt) PROMPT="$2"; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    --resolution) RESOLUTION="$2"; shift 2 ;;
    --ratio) RATIO="$2"; shift 2 ;;
    --duration) DURATION="$2"; shift 2 ;;
    --output-dir) OUTPUT_DIR="$2"; shift 2 ;;
    --output-name) OUTPUT_NAME="$2"; shift 2 ;;
    --max-wait) MAX_WAIT="$2"; shift 2 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROMPT" ]]; then
  echo "错误: 必须通过 --prompt 提供视频描述" >&2; exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=resolve_key.sh
source "$SCRIPT_DIR/resolve_key.sh"
resolve_token_plan_key || exit 3

BASE_URL="https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1"

BODY=$(python3 - "$PROMPT" "$MODEL" "$RESOLUTION" "$RATIO" "$DURATION" <<'EOF'
import json, sys
prompt, model, resolution, ratio, duration = sys.argv[1:6]
print(json.dumps({
    "model": model,
    "input": {"prompt": prompt},
    "parameters": {"resolution": resolution, "ratio": ratio, "duration": int(duration)},
}, ensure_ascii=False))
EOF
)

TASK_RESPONSE=$(curl -s --max-time 120 -X POST "$BASE_URL/services/aigc/video-generation/video-synthesis" \
  -H "X-DashScope-Async: enable" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "$BODY")

# 提交阶段就可能撞上配额/权限/密钥问题，先分类退出，避免进入无意义的轮询
python3 "$SCRIPT_DIR/api_error.py" "$TASK_RESPONSE" "文生视频 model=$MODEL" || exit $?

TASK_ID=$(python3 - "$TASK_RESPONSE" <<'EOF'
import json, sys
resp = json.loads(sys.argv[1])
task_id = resp.get("output", {}).get("task_id")
if not task_id:
    print(f"任务提交失败: {json.dumps(resp, ensure_ascii=False)[:500]}", file=sys.stderr)
    sys.exit(1)
print(task_id)
EOF
)
echo "任务已提交，ID: ${TASK_ID}，等待生成..."

ELAPSED=0
INTERVAL=15
UNKNOWN_STREAK=0
while true; do
  sleep "$INTERVAL"
  ELAPSED=$((ELAPSED + INTERVAL))
  if (( ELAPSED > MAX_WAIT )); then
    echo "错误: 等待超时（${MAX_WAIT}s），任务仍未完成。" >&2
    echo "任务没有丢失，可稍后用以下命令继续查询（成功后从 output.video_url 下载）:" >&2
    echo "  curl -s \"$BASE_URL/tasks/$TASK_ID\" -H \"Authorization: Bearer \$DASHSCOPE_API_KEY\"" >&2
    exit 4
  fi

  STATUS_RESPONSE=$(curl -s --max-time 60 "$BASE_URL/tasks/$TASK_ID" -H "Authorization: Bearer $TOKEN" || echo '')
  STATUS=$(python3 - "$STATUS_RESPONSE" <<'EOF'
import json, sys
raw = sys.argv[1]
try:
    print(json.loads(raw).get("output", {}).get("task_status", "UNKNOWN"))
except (json.JSONDecodeError, AttributeError):
    print("UNKNOWN")
EOF
)

  # 网络抖动或响应残缺会得到 UNKNOWN。视频要跑好几分钟，为一次读取失败就丢掉
  # 整个任务很浪费，所以容忍连续几次未知状态，只有持续读不到才判定异常。
  if [[ "$STATUS" == "UNKNOWN" ]]; then
    UNKNOWN_STREAK=$((UNKNOWN_STREAK + 1))
    if (( UNKNOWN_STREAK >= 4 )); then
      echo "错误: 连续 ${UNKNOWN_STREAK} 次无法读取任务状态。最后一次响应:" >&2
      echo "${STATUS_RESPONSE:-<空响应>}" | head -c 500 >&2
      echo >&2
      echo "任务可能仍在运行: curl -s \"$BASE_URL/tasks/$TASK_ID\" -H \"Authorization: Bearer \$DASHSCOPE_API_KEY\"" >&2
      exit 1
    fi
    echo "状态读取失败（第 ${UNKNOWN_STREAK} 次），继续重试...（已等待 ${ELAPSED}s）"
    continue
  fi
  UNKNOWN_STREAK=0

  if [[ "$STATUS" == "SUCCEEDED" ]]; then
    VIDEO_URL=$(python3 - "$STATUS_RESPONSE" <<'EOF'
import json, sys
resp = json.loads(sys.argv[1])
url = resp.get("output", {}).get("video_url")
if not url:
    print(f"SUCCEEDED 但未找到 video_url: {json.dumps(resp, ensure_ascii=False)[:500]}", file=sys.stderr)
    sys.exit(1)
print(url)
EOF
)
    mkdir -p "$OUTPUT_DIR"
    [[ -n "$OUTPUT_NAME" ]] || OUTPUT_NAME="generated_$(date +%Y%m%d_%H%M%S).mp4"
    OUTPUT_PATH="$OUTPUT_DIR/$OUTPUT_NAME"
    curl -sS --fail --max-time 600 -o "$OUTPUT_PATH" "$VIDEO_URL" || {
      echo "错误: 视频下载失败。任务已成功，可用该 URL 手动下载:" >&2
      echo "$VIDEO_URL" >&2
      rm -f "$OUTPUT_PATH"
      exit 1
    }
    # 校验是真 MP4：签名 URL 过期会返回 XML 错误页，不校验就会得到假 .mp4
    python3 - "$OUTPUT_PATH" <<'EOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
head = p.read_bytes()[:12]
if b"ftyp" not in head or p.stat().st_size < 10240:
    print(f"错误: 下载的文件不是有效 MP4（{p.stat().st_size} 字节，头部 {head!r}）。", file=sys.stderr)
    p.unlink(missing_ok=True)
    sys.exit(1)
print(f"视频已下载: {p} ({p.stat().st_size // 1024} KB)")
EOF
    echo "VIDEO_PATH=$(cd "$(dirname "$OUTPUT_PATH")" && pwd)/$(basename "$OUTPUT_PATH")"
    exit 0
  elif [[ "$STATUS" == "FAILED" || "$STATUS" == "CANCELED" ]]; then
    # 失败详情可能带 code/message（如内容审核），交给统一分类器解释
    python3 "$SCRIPT_DIR/api_error.py" "$STATUS_RESPONSE" "视频任务 $STATUS" || exit $?
    echo "视频生成失败（状态 $STATUS）: $STATUS_RESPONSE" >&2
    exit 1
  fi
  echo "生成中...（已等待 ${ELAPSED}s，状态: ${STATUS}）"
done
