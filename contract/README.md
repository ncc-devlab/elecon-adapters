# contract/ — 跨端共享契约

脚本扩展包与客户端 UI 之间的唯一耦合面。预发版阶段保持 **`v1.0` 单基线**（`format = elecon-script/1`、`sdkVersion = 1`、全部业务能力 `schemaVersion = 1.0`）。

## 目录组成

- `schema/`：40 项标准业务能力的输出（`*.schema.json`）与入参（`params.*.schema.json`）JSON Schema（Draft 2020-12）。
- `capability/registry.json`：所有合法 capability ID 及其输入输出 Schema 映射表。
- `script-capabilities.json`：能力策略属性（是否可缓存、排他、前台限定、是否允许合流与预取目标）唯一事实源。
- `script-package.schema.json`：学校脚本包 `manifest` 结构校验定义。
- `signed-script-package.schema.json`：`elecon-script/1` 签名包 `package.json` 载荷定义。
- `script-sdk/`：脚本运行时 API 类型声明（`types.d.ts`、`globals.d.ts`、`package-page.d.ts`）与编译示例。
- `generated/`：由 `npm run codegen -w tools` 自动生成的 Dart 包（`elecon_contract`）与 TypeScript 类型声明。

## 建模基本原则

| 约定 | 规则 |
|---|---|
| 时间与日期 | 瞬时时刻字段以 `*At` / `*Deadline` 结尾，用 RFC3339 `date-time`；日历日以 `*Date` 结尾，用 `YYYY-MM-DD` |
| 金额 | 整数最小货币单位 `amountMinor` + 三字母 `currency`，严禁浮点数 |
| 缺失与未知 | 未知字段省略（不等同于 `0` / `false`）；仅在 Schema 显式包含 `unknown` 时才允许返回未知枚举 |
| 实体身份 | ID 作用域绑定在来源包与学校身份内，不同包返回的同名字符串不自动视为同一实体 |
