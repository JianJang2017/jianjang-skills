#!/usr/bin/env bash
# 解析 Token Plan API Key，供其他脚本 source 使用。
#
# 为什么需要单独一层：Claude Code 自身会把网关密钥写进 ANTHROPIC_AUTH_TOKEN，
# 它和 Token Plan 套餐密钥（sk-sp- 前缀）是两把完全不同的钥匙。按固定顺序
# 取第一个非空变量，很容易拿到网关密钥去调百炼，结果是 401 InvalidApiKey ——
# 报错信息还会把人引向"密钥失效"的错误方向。所以这里按"谁真的像 Token Plan
# 密钥"来选，而不是按变量名的先后顺序。
#
# 成功后设置 TOKEN 变量；失败则打印原因并 return 非 0。

resolve_token_plan_key() {
  local candidates=("${ANTHROPIC_AUTH_TOKEN:-}" "${DASHSCOPE_API_KEY:-}" "${QWEN_API_KEY:-}")
  local names=("ANTHROPIC_AUTH_TOKEN" "DASHSCOPE_API_KEY" "QWEN_API_KEY")
  local i

  # 第一优先：明确带 sk-sp- 前缀的，就是套餐密钥
  for i in "${!candidates[@]}"; do
    if [[ "${candidates[$i]}" == sk-sp-* ]]; then
      TOKEN="${candidates[$i]}"
      TOKEN_SOURCE="${names[$i]}"
      return 0
    fi
  done

  # 退而求其次：没有 sk-sp- 的，用第一个非空值试试（自建代理/网关可能改过前缀），
  # 但要提醒用户，因为这是 401 最常见的来源。
  for i in "${!candidates[@]}"; do
    if [[ -n "${candidates[$i]}" ]]; then
      TOKEN="${candidates[$i]}"
      TOKEN_SOURCE="${names[$i]}"
      echo "警告: 未找到 sk-sp- 前缀的 Token Plan 密钥，回退使用 ${names[$i]}（前缀 ${candidates[$i]:0:6}...）。" >&2
      echo "      若返回 401 InvalidApiKey，说明这把不是 Token Plan 套餐密钥，请设置 DASHSCOPE_API_KEY=sk-sp-..." >&2
      return 0
    fi
  done

  echo "错误: 未找到 API Key。请设置 Token Plan 套餐密钥（sk-sp- 前缀）：" >&2
  echo "      export DASHSCOPE_API_KEY=sk-sp-..." >&2
  echo "      注意 ANTHROPIC_AUTH_TOKEN 常被 Claude Code 用作网关密钥，不能用来调用本 API。" >&2
  return 3
}
