# 镜像与维护

当前镜像固定核心 `f25b5074d9d4948178d914ed10f2246c6553f9d3`，通过核心原有 `scripts/mirror-to-adapters-repo.mjs` 生成，未手工改写 `vendor/`。SDK28/29、`elecon-script/4` 和签名实现均取自这一快照。

更新时在干净核心检出运行：

```bash
node scripts/mirror-to-adapters-repo.mjs /path/to/elecon-adapters-candidate
```

目标应是候选分支/工作树。核对 `vendor/MIRROR.md` 的干净 SHA、核心依赖与本仓 package.json；按需更新锁文件，再从无核心检出的干净目录执行 `npm ci`、`npm run check`、`npm run build`。审核整组镜像、依赖和验证结果后再合并。镜像可能删除文件，不逐文件手工拼接。

核心现有 `.github/workflows/mirror-adapters.yml` 会直接推送公开仓。本次核心只读，未修改工作流、远端权限或分支保护。**合并本迁移前，维护者需暂停旧自动推送，或改为候选分支和 PR 并要求本仓 CI 通过。** 本仓的检查无法代替远端分支保护。

CI 的 PR 工作流只有读取仓库权限，不使用发布密钥、不访问学校。测试密钥只存在临时目录并在结束时删除；构建交接物不自动发布。源码发布前仍需核实学校行为、授权许可、身份和网络范围。现行宿主的导入与批准是独立验收，不把 Node 测试等同设备运行。

历史恢复基线与本机未提交改动见 [迁移记录](migration.md)。如需回退，回退整组迁移提交，保持 vendor、根工具、依赖、锁文件和 CI 一致；不要据旧构建成功重新宣称 V1 可被当前宿主执行。
