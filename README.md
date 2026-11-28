# iRingo WeatherKit WK3 本地测试包（Surge iOS）

只接管 HTTPS 的 `weatherkit.apple.com/api/v3/weather/` 响应。中国大陆的实况、逐小时和逐日预报尝试使用彩云天气。若客户端请求中国标准空气质量，则用彩云天气的美国口径 AQI 与对应标准标识；不可用时保留苹果数据。分钟降水、预警及其他未选择的产品不在替换范围。没有更改代理策略，也没有重定向到第三方中转；开启后，彩云天气会收到查询所需的坐标。请仅在你愿意使用这个数据源时启用。

## 安装、验证、回退

1. 将 [模块原始链接](https://raw.githubusercontent.com/unicom2zero/surge-weatherkit-wk3/wk3-us-aqi/WeatherKit-WK3-local.sgmodule) 复制到 Surge → 模块 → 安装新模块，或使用 [在 Surge 中安装](surge:///install-module?url=https%3A%2F%2Fraw.githubusercontent.com%2Funicom2zero%2Fsurge-weatherkit-wk3%2Fwk3-us-aqi%2FWeatherKit-WK3-local.sgmodule)。
2. 启用「iRingo WeatherKit WK3 美国 AQI 诊断版」，保持脚本和 MITM 开启并使用既有受信任证书。已安装的 v3.3.2 可保留；不要同时开启其它匹配 WK3 的开发版或 Rewrite 版。
3. 在 iPhone 天气打开一个未查看过的国内城市。Surge 最近请求应仍是 Apple 域名、`/api/v3/weather/`。脚本日志 `iRingo-WK3-Local` 出现 `response rewritten` 才说明脚本返回了修改后的数据，再对照实况或预报；HTTP 200 本身不说明改写成功。可在空气质量详情核对标准，也可看脚本日志单行「WK3 核对」；真机界面还需验证。
4. 如温度不出、模块找不到脚本或天气变慢，关掉这个新增模块并刷新天气即可。无需重装原模块。

相对脚本路径与本地模块目录见 [Surge 脚本文档](https://manual.nssurge.com/scripting/overview.html) 和 [本地模块文档](https://manual.nssurge.com/profile/module.html)。本包没有经过 iPhone 真机运行验证。

## 改动与复现

- 基于 [NSRingo 开发分支](https://github.com/NSRingo/WeatherKit/tree/aab9c782e145257edc15178ac9b585bbf1eedfe6) 的 [公开固定构建](https://gist.githubusercontent.com/VirgilClyne/862db28df04be7523476d10b61b128f2/raw/d29aca3220b859bdbd24d0e9b382a9b92bfe63e3/response.dev.bundle.js)，不是上游正式版。未改动上游仓库。上游授权见 LICENSE。
- 二进制 WK3 走 WK3 表结构：将供应商的单个天气代码装入 WK3 所需列表；遇到不可直接映射的嵌套字段（如只有一个数值的小时降水量）保留 Apple 对应时段原值。JSON 不套用二进制规则。非成功响应、无法解析及未产生改写时维持原样。
- `python3 build-local.py <下载的上游构建>` 校验固定 SHA-256 后生成脚本；`node --test test-replay.mjs` 回放测试。合成数据，模拟 Surge 和彩云天气，不访问真实天气连接。
- 23 项离线测试通过，涵盖实况、逐小时、逐日、JSON、WK3 FlatBuffer、非选中数据保留、失败时直通、域名和路径范围。正式上游源码构建因其 GitHub Packages 需要认证，未从源码重建全套依赖；测试的是交付的本地适配脚本。

本分支包含风向修复测试版：将有小数的合法风向圆整为整数度，无效角度保留 Apple 原值。测试时请停用旧的 WK3 测试模块以免抢占响应脚本。

诊断模块沿用同样的改写逻辑，核对原始与实际输出的数据集；日志只列状态、供应商类别和同一时段的温度示例。不需要打开全量 DEBUG。测试请停用其它 WK3 模块。
