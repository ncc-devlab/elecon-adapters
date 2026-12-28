# 普通 JavaScript 与 `@elecon/sdk` 模板

使用 ES 模块、`@elecon/sdk` 的 `defineAdapter` / `errors`，以及标准全局 `fetch`、`Request` 和 `Headers`。辅助函数不需要注册。此模板只读取公开通知，不获取凭据、不自动重试或预加载；数据经 `notice.list` 交给原生卡片。

`school.example` 和返回数据结构均为合成示例。接入时修改声明域名、请求地址与学校字段转换，再提升包版本并安装批准。不得把示例接口当作实际学校服务。

从仓库根目录打包：

```sh
npm run scripts:package -w tools -- --project school-scripts/_template/standard-js --out /tmp/standard-js.eleconpkg
```

运行接口是有界缓冲子集：无流、Blob/FormData、浏览器 Cookie/CORS 模拟；不支持的请求选项明确失败。`AbortSignal` 可停止本地等待，不撤回已发出的操作。

类型入口：[index.d.ts](../../../contract/script-sdk/index.d.ts) 与 [globals.d.ts](../../../contract/script-sdk/globals.d.ts)（使用 ES2022 lib，不混入完整 DOM 类型）。`errors` / `elecon.errors` 提供 `authRequired`、`configRequired`、`unavailable`、`invalidResponse`、`business(code, message?)`、`cancelled()` 以及 `isHostError` / `isCancelled` / `isTimeout` 统一错误与取消分类。
