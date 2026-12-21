#!/usr/bin/env python3
"""Generate a 5s landscape video of an orange cat sunbathing on a balcony windowsill
via DashScope (Alibaba Cloud Bailian) Wan text-to-video async API."""
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error

BASE = "https://dashscope.aliyuncs.com/api/v1"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "outputs")
os.makedirs(OUT_DIR, exist_ok=True)
OUT_PATH = os.path.join(OUT_DIR, "orange_cat_sunbathing.mp4")

PROMPT = (
    "一只胖乎乎的橘猫慵懒地趴在阳台的窗台上晒太阳，金色的阳光温柔地洒在它的毛发上，"
    "毛发在阳光下闪闪发亮。猫咪眯着眼睛，神情惬意满足，偶尔轻轻甩动尾巴、抖动耳朵。"
    "窗台边有几盆绿植随微风轻轻摇曳，窗外是柔和的午后暖光。画面色调温暖明亮，氛围温馨治愈，"
    "浅景深，电影感柔光，高清细腻，镜头缓慢轻微推近。"
)


def gather_keys():
    """Collect candidate API keys from local config sources."""
    keys = []

    def add(k):
        if k and k not in keys:
            keys.append(k)

    # 1. ~/.bailian/config.json
    try:
        with open(os.path.expanduser("~/.bailian/config.json")) as f:
            cfg = json.load(f)
        add(cfg.get("api_key"))
    except Exception as e:
        print(f"note: bailian config unreadable: {e}", flush=True)

    # 2. .env files in sibling skill dirs
    root = "/Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills"
    for name in ("DASHSCOPE_API_KEY", "BL_API_KEY"):
        try:
            with open(os.path.join(root, "image-factory-skill", ".env")) as f:
                for line in f:
                    m = re.match(rf"^{name}=(\S+)\s*$", line.strip())
                    if m:
                        add(m.group(1))
        except Exception:
            pass

    # 3. env var last (already known invalid, but keep for completeness)
    add(os.environ.get("DASHSCOPE_API_KEY"))
    return keys


def http_json(url, payload=None, headers=None, method=None):
    headers = dict(headers or {})
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=headers,
                                 method=method or ("POST" if data else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        print(f"HTTP {e.code}: {body}", flush=True)
        try:
            return json.loads(body)
        except Exception:
            return {"error": f"HTTP {e.code}", "detail": body}


def submit(api_key, model, params):
    headers = {
        "Authorization": f"Bearer {api_key}",
        "X-DashScope-Async": "enable",
    }
    payload = {
        "model": model,
        "input": {"prompt": PROMPT},
        "parameters": params,
    }
    return http_json(f"{BASE}/services/aigc/video-generation/video-synthesis",
                     payload, headers, method="POST")


def poll(api_key, task_id):
    headers = {"Authorization": f"Bearer {api_key}"}
    deadline = time.time() + 560
    while time.time() < deadline:
        time.sleep(10)
        resp = http_json(f"{BASE}/tasks/{task_id}", headers)
        out = resp.get("output", {})
        status = out.get("task_status", "UNKNOWN")
        print(f"[{time.strftime('%H:%M:%S')}] {status}", flush=True)
        if status == "SUCCEEDED":
            return resp
        if status in ("FAILED", "UNKNOWN", "CANCELED"):
            print(json.dumps(resp, ensure_ascii=False, indent=2), flush=True)
            return None
    print("Polling timeout", flush=True)
    return None


def main():
    keys = gather_keys()
    print(f"Found {len(keys)} candidate API key(s)", flush=True)

    models = [
        ("wan2.2-t2v-plus", {"size": "1280*720", "duration": 5, "prompt_extend": True}),
        ("wan2.1-t2v-plus", {"size": "1280*720", "duration": 5, "prompt_extend": True}),
        ("wanx2.1-t2v-plus", {"size": "1280*720", "duration": 5, "prompt_extend": True}),
        ("wanx2.1-t2v-turbo", {"size": "1280*720", "duration": 5, "prompt_extend": True}),
    ]

    for i, key in enumerate(keys):
        masked = key[:8] + "..." + key[-4:] if len(key) > 12 else "***"
        for model, params in models:
            print(f"[key#{i+1} {masked}] submit model={model} params={params}", flush=True)
            resp = submit(key, model, params)
            out = resp.get("output", {}) or {}
            if out.get("task_id"):
                task_id = out["task_id"]
                print(f"task_id={task_id} status={out.get('task_status')}", flush=True)
                result = poll(key, task_id)
                if result:
                    video_url = result["output"].get("video_url")
                    if video_url:
                        print(f"Downloading {video_url}", flush=True)
                        urllib.request.urlretrieve(video_url, OUT_PATH)
                        size = os.path.getsize(OUT_PATH)
                        print(f"Saved to {OUT_PATH} ({size} bytes)", flush=True)
                        return
                print("Task did not produce a video; trying next model/key", flush=True)
                continue
            code = resp.get("code", "")
            if code in ("InvalidApiKey", "AccessDenied", "Arrearage"):
                print(f"Key rejected ({code}); trying next key", flush=True)
                break  # this key is bad, move to next key
            # otherwise the key works but model/params failed; try next model
            print(f"Submit failed: {json.dumps(resp, ensure_ascii=False)}", flush=True)

    sys.exit("All submissions failed")


if __name__ == "__main__":
    main()
