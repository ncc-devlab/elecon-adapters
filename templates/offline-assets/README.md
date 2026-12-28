# 包内离线资产示例

`notice.list` 用模型的首字节在标签表中选择一条通知。`assets/` 目录下的模型与标签由 `@elecon/sdk` 编译器自动收集打包；代码只需通过 `elecon.assets.readBytes("assets/...")` 读取逻辑路径。示例不访问网络。

从仓库根目录运行下列命令。发布者首次签发时创建自己的 Ed25519 密钥，后续版本复用：

```sh
npm run scripts:package -w tools -- \
  --project school-scripts/_template/offline-assets \
  --key publisher.pem \
  --out /tmp/example.eleconpkg
```
