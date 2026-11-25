# 来源与依赖

`vendor/` 由核心 `f25b5074d9d4948178d914ed10f2246c6553f9d3` 的镜像脚本生成，来源记录见 [MIRROR.md](vendor/MIRROR.md)。核心源码的 MIT 文本保留在 [LICENSES/elecon-MIT.txt](LICENSES/elecon-MIT.txt)；文件中更具体的上游声明继续适用。

| 组件 | 来源 | 用途 | 许可证 |
|---|---|---|---|
| ajv、ajv-formats | npm 同名包 | 作者侧清单与业务 schema 校验 | MIT |
| esbuild | npm `esbuild` | 作者侧单 ESM 编译、测试加载 | MIT |
| tsx | npm `tsx` | 运行镜像 TypeScript 工具 | MIT |
| TypeScript | npm `typescript` | SDK 类型检查 | Apache-2.0 |
| @types/node | npm `@types/node` | Node 工具类型 | MIT |
| HTML stdlib | 核心 `adapters/_stdlib` | 宿主 HTML 解析及离线测试 | 包内第三方声明见下文 |

开发工具不进入学校源码包。锁文件固定直接及间接依赖；stdlib 的依赖清单与锁文件随镜像交付，包含 htmlparser2、domhandler、domutils、css-select 等依赖。`elecon:html` 在学校构建中为宿主模块，不重复打包该 stdlib。上游许可文本及精确版本记录另存 [LICENSES/html-stdlib](LICENSES/html-stdlib/README.md)，不能由核心 MIT 替代。

历史公开仓 `e0ccfb3` 没有统一 LICENSE，不能由本次重构替旧学校代码补授 MIT。复旦、西交保留来源并标为许可待确认的迁移候选；正式分发前由维护者确认来源和授权。新增作者工具与合成示例的项目整体发布许可也应由维护者明确，核心 MIT 文本不自动覆盖它们。

本仓不复制核心 `school-scripts/xidian` 或 `xidian-chaoxing` 的实现；其中部分内容有独立 MPL-2.0 声明，不得因核心根 MIT 而重标许可。
