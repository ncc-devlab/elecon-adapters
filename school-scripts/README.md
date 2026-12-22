# school-scripts/

学校源码包目录。每个子目录是一个可独立签名的 `elecon-script/1` 包。

| 目录 | 说明 |
|---|---|
| `xidian/` | 西电本科生/研究生基础包（MPL-2.0） |
| `xidian-chaoxing/` | 西电学习通本科生/研究生增强包（MPL-2.0） |
| `fudan/` | 复旦大学本科生院公开通知（社区候选） |
| `xjt/` | 西安交通大学教务处公开通知（社区候选，列表 + 详情） |
| `thu/` | 清华大学 THU Info 公开公告（社区候选，列表 + 详情） |
| `helloworld/` | 离线合成示例 |
| `_template/` | 核心作者模板镜像 |

约定：

- 包目录名使用小写短名，包身份以 `manifest.json` 的 `id` / `schoolId` 为准。
- 测试放在 `tests/`，只使用合成数据。
- `dist/`、`signed/` 是本地构建产物，已被 `.gitignore` 排除。
- 西电与学习通包的多入口构建由 `tools/src/script/xidian.ts`、`chaoxing.ts` 完成；新增同类包时复用 `school-packages.ts` 的发布者指纹校验。
