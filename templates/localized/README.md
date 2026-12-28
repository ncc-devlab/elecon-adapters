# 包内多语言示例

虚构学校示例，不联网、不读取凭据。作者在 `locales/tr.json` 与 `locales/uz.json` 中选择土耳其语 `tr` 与乌兹别克语 `uz`，并在 `elecon.package.ts` 中指定 `defaultLocale: "tr"`，说明脚本语言不受核心界面语言列表限制。编译器会自动将 `locales/*.json` 编译进包内 `manifest.localization`，安装时随包校验并受 digest 授权。

```sh
npm run scripts:package -w tools -- \
  --project school-scripts/_template/localized \
  --out /tmp/school-localized-example.eleconpkg
```

`ctx.locale` 是请求语言，`ctx.i18n.locale` 是协商后的包语言。未适配的语言回退 `tr`；新增语言只需在 `locales/` 下添加对应 JSON 字典并更新包版本，缺少的条目回退默认语言。`{name}` 参数必须在各翻译中一致。
