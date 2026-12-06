# 西安电子科技大学基础包

包括本科包 `school-xidian-undergraduate` 和研究生包 `school-xidian-postgraduate`。每个 `.eleconpkg` 的 `package.json` 列明学校、包版本、SDK 和 JS 入口路径；按入口描述符的 SHA-256 从 `blobs/` 取得实际分发的 UTF-8 源码。维护用的分模块源码及构建说明位于 elecon 仓库的 `school-scripts/xidian/`。再分发时请随附对应版本的源码获取方式、本说明和两份许可证，并保留包内版权声明。

Copyright 2023–2025 BenderBlog Rodriguez and contributors. Copyright 2025 Traintime PDA authors. Copyright 2026 elecon contributors.

学校脚本及其教务、登录、校园卡和图书馆适配使用 MPL-2.0，完整文本随包提供于 `LICENSE.txt`。协议及字段参考 Traintime PDA 提交 `e780e4d01ea740c979ff5c31b9db439dbc586864` 的 IDS、课表、成绩、考试、学期、空教室、校园卡、图书馆会话以及学期和时间模型。[上游源码](https://github.com/BenderBlog/traintime_pda/tree/e780e4d01ea740c979ff5c31b9db439dbc586864)

睿思表单适配参考同一版本的 `lib/external/ruisi_flutter/`。该部分保留 BSD-3-Clause 版权和条款，完整文本随包提供于 `RUISI-LICENSE.txt`。
