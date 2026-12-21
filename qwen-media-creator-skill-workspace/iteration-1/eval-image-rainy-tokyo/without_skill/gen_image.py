#!/usr/bin/env python3
"""Generate an image via DashScope (Qwen) API and download it to ./outputs/."""
import json
import os
import sys
import time
import urllib.request

API_KEY = os.environ.get("DASHSCOPE_API_KEY")
if not API_KEY:
    sys.exit("DASHSCOPE_API_KEY not set")

PROMPT = (
    "雨夜的东京街头，霓虹灯招牌倒映在湿漉漉的柏油路面上，赛博朋克氛围。"
    "街道两旁密集的日文霓虹招牌闪烁着粉色、青色、紫色光芒，"
    "远处高楼灯火朦胧，细雨如丝，路面积水反射出斑斓的光晕，"
    "撑伞的行人剪影走过，电影感构图，浅景深，高细节，氛围感强烈，8K画质。"
)

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "outputs")
os.makedirs(OUT_DIR, exist_ok=True)


def http_json(url, payload=None, headers=None, method=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode())


def try_qwen_image():
    """qwen-image via multimodal-generation endpoint (sync)."""
    url = "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation"
    payload = {
        "model": "qwen-image",
        "input": {
            "messages": [{"role": "user", "content": [{"text": PROMPT}]}]
        },
        "parameters": {"size": "1328*1328", "n": 1, "watermark": False},
    }
    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
    }
    resp = http_json(url, payload, headers)
    print("qwen-image response:", json.dumps(resp, ensure_ascii=False)[:500])
    content = resp["output"]["choices"][0]["message"]["content"]
    for item in content:
        if isinstance(item, dict) and item.get("image"):
            return item["image"]
    raise RuntimeError("no image in response: " + json.dumps(resp, ensure_ascii=False))


def try_wanx(model):
    """wanx async task API: create task, poll, return image URL."""
    create_url = "https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis"
    payload = {
        "model": model,
        "input": {"prompt": PROMPT},
        "parameters": {"size": "1024*1024", "n": 1},
    }
    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
        "X-DashScope-Async": "enable",
    }
    resp = http_json(create_url, payload, headers)
    print(f"{model} create response:", json.dumps(resp, ensure_ascii=False)[:400])
    task_id = resp["output"]["task_id"]
    poll_url = f"https://dashscope.aliyuncs.com/api/v1/tasks/{task_id}"
    for _ in range(60):
        time.sleep(5)
        status_resp = http_json(
            poll_url, headers={"Authorization": f"Bearer {API_KEY}"}
        )
        status = status_resp["output"]["task_status"]
        print(f"{model} task {task_id}: {status}")
        if status == "SUCCEEDED":
            return status_resp["output"]["results"][0]["url"]
        if status == "FAILED":
            raise RuntimeError(json.dumps(status_resp, ensure_ascii=False))
    raise TimeoutError("task polling timed out")


def download(url, dest):
    urllib.request.urlretrieve(url, dest)
    size = os.path.getsize(dest)
    print(f"saved {dest} ({size} bytes)")
    return size


def main():
    errors = []
    # 1) qwen-image
    try:
        img_url = try_qwen_image()
        dest = os.path.join(OUT_DIR, "rainy_tokyo_cyberpunk.png")
        if download(img_url, dest) > 1000:
            print("RESULT:", dest)
            return
    except Exception as e:  # noqa: BLE001
        errors.append(f"qwen-image: {e}")
        print("qwen-image failed:", e)

    # 2) fallbacks
    for model in ("wanx2.1-t2i-plus", "wanx-v1"):
        try:
            img_url = try_wanx(model)
            dest = os.path.join(OUT_DIR, "rainy_tokyo_cyberpunk.png")
            if download(img_url, dest) > 1000:
                print("RESULT:", dest)
                return
        except Exception as e:  # noqa: BLE001
            errors.append(f"{model}: {e}")
            print(f"{model} failed:", e)

    sys.exit("ALL FAILED: " + " | ".join(errors))


if __name__ == "__main__":
    main()
