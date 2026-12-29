---
name: elecon-adapter-fix
description: >-
  当某所学校的教务网或通知页发生改版导致适配器失败时，用最小化改动快速定位、修复并补齐回归测试。
  当用户提供故障 Issue、报错码或脱敏后的新页面结构片段时使用。
---

# Elecon 学校适配器 5 分钟热修路径

目标：**最小化改动面、权限零扩大、必补防回归测试、严格脱敏**。

## 步骤 1 · 定界与复现

1. 读取目标包 `school-scripts/<school>/elecon.package.ts`、对应 `src/` 文件与 `tests/`。
2. 对照脱敏后的新页面/JSON 样本或错误码（`source_response_invalid`、`network_denied`、`schema_validation_failed`），定位具体失效选择器、字段映射或接口路径。
3. **先写失败回归测试**：将脱敏后的新样本（确保无真实学号/Cookie/手机/姓名）加进 `tests/`，运行测试确认能稳定复现问题。

## 步骤 2 · 最小化修复

1. 优先通过 `elecon:html` 选择器、字段解析兼容或路径更新完成修复；
2. 遵循 **权限零扩大原则**：除非源站确实迁了新域名，否则不要无故扩大 `origins`、`permissions`、`accounts` 或引入新的非教育网域名；若确实新增域名，必须在 PR 说明中显式注明原因；
3. 按 `elecon-script/1` 版本规则：发版包只递增修订号（如 `1.0.0` → `1.0.1`），**严禁更改既有 `id` 与 `schoolId`**。

## 步骤 3 · 单命令闭环验证

```bash
npx elecon verify ./school-scripts/<school> --json   # (@elecon/cli >= 1.0.0-alpha.4)
npx elecon preview ./school-scripts/<school> --fixture <routes.json>  # 本机浏览器实时预览校验
npm run check                                         # 全仓门禁
```
确认：
- 新旧测试全部通过；
- `piiScan` 零 error；
- `quickjsCompat` 零 error；
- `manifest` 权限变化符合预期并可确定性复现 `packageDigest`。
