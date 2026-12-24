# iRingo WeatherKit WK3

[Surge 模块长期更新地址](https://raw.githubusercontent.com/unicom2zero/surge-weatherkit-wk3/wk3-us-aqi/WeatherKit-WK3-local.sgmodule) · [旧版回滚](https://raw.githubusercontent.com/unicom2zero/surge-weatherkit-wk3/08a237c9e6a22651bba4d976792f4be683454788/WeatherKit-WK3-local.sgmodule)

## 1.2.5：兼容彩云实际 AQI 接口格式

- 按彩云 v2.6 文档校验响应的纬度、经度顺序；当实况未提供单独观测时间但服务器实时响应时间有效时，允许使用供应商返回的 AQI，仅将该时间作为报告时间，不用于昨日观测对比。
- 补齐与替换共用 AQI 编码结构；不填造浓度、读数或历史记录。增加无数据原因日志。107 项回放通过，真机待验证。

## 1.2.4：补齐缺失的空气质量

- 中国大陆请求了 `airQuality` 但 Apple 响应缺失或明确不可用时，使用通过时间、位置、AQI 标准及污染物校验的彩云美标数据创建产品；原有国标 AQI 替换和昨日对比逻辑保留。
- 不强制添加未请求的产品；无有效数据时保留原响应。日志用 `AQI:已补齐` 区分新建与替换。100 项离线回放通过，真机显示待验证。

## 1.2.3：补齐阵雨提示时间句式

- 支持已验证的 until（持续至）和 from/to（开始与结束时间可省略日期标签）阵雨提示。只翻译文本，不修改时间戳和天气数据。
- 支持同一响应多条已识别提示；未知文案保留。85 项离线回放通过，真机待验证。

## 1.2.2：天气提示中文化

- 将已确认的 Apple 阵雨提示卡标题及时间描述翻译为简体中文，保留 Apple 的预报起止时间与其他数据；不匹配的提示保持原样。
- 保留美标 AQI、昨日 AQI 对比、天气和分钟降水功能。名称简化，版本及功能列于模块描述；安装链接不变。
- 76 项离线回放通过；真机阵雨提示显示仍待验证。

## 1.2.1：WK3 预报字段兼容

- 适配实况、逐小时、逐日和日内时段的新增字段，保留 Apple 字段原值；仍遇到未识别字段时，保留对应原产品。AQI 与分钟降水策略不变。
- iPhone 上的兼容预览已验证实况、逐小时、逐日均能改写。常用链接不变；在 Surge 更新常用模块后，关闭兼容预览与字段诊断模块。

## 1.2.0：昨日美标 AQI 对比

- 仅在本机 Surge 留存已获取的彩云美标 AQI 实况。再次获取同一点位附近、昨天同一小时的样本时，比较美国 AQI 等级，写入好转、同等级、变差；没有真实的旧观测则留空，不跨地点、时段或标准补值。不会额外轮询、不调用历史接口、不上传记录。
- 最多保留近 48 小时或 240 条记录，下次获取有效数据时清理。刚更新没有补录历史，请次日同一小时再查看同一城市。Surge 参数 `aqiYesterday=false` 可停止记录和比较；无需 BoxJs。

## 1.1.1：兼容分钟降水实测数据

- 同时接受彩云分钟概率的 0–1 和 0–100 两种格式。对于仅说「有降水」且开头连续有降水的数据，只有彩云同地点的新鲜实况确认雨或雪，才补上降水类型；不抬高雨量。核对日志增加摘要类型。

## 1.1.0：分钟级降水

- 保留美标 AQI、实况、逐小时和逐日预报与核对日志。没有修改天气预警、地图图层或 v2 天气。
- 默认使用彩云天气，在中国大陆 WK3 请求了 `forecastNextHour` 且 Apple 无该产品（或标为暂不可用）时补数据。来源无效、超时或数据过期则保留 Apple 响应。对明确属于中国大陆的可用性响应，只补 `forecastNextHour`，不删除 Apple 的其他能力。
- 模块参数 `nextHourProvider`：`ColorfulClouds`（默认），`QWeather`（需在 Surge 本地填写个人 API Host、API Key，Host 仅限 *.qweatherapi.com），`WeatherKit`（不添加分钟级降水）。和风天气用的是五分钟粒度数据，按 iRingo 方式展开到分钟时间轴。两个来源都可能因配额或授权无法提供数据。查询会把所查位置发送给选用的数据源；不接入额外中转。不要把 API Key 放进公开配置或日志。
- Surge 里只启用一个会处理这些 WK3 规则的天气模块。本版增加了可用性规则，如旧 iRingo WeatherKit 也匹配 `/api/v1/availability/`，测试时先停用旧天气模块；地图模块不用停。
- 在有短时降水的城市打开天气；晴天不显示分钟卡片是正常的。日志 `分钟降水:已改写` 表示出站响应含新的分钟数据；降水通知仍需在天气 App 里单独设置，本版未在真机验证通知，不保证推送生效。

## 复现与测试

沿用 [NSRingo 开发分支](https://github.com/NSRingo/WeatherKit/tree/aab9c782e145257edc15178ac9b585bbf1eedfe6) 的 [固定公开构建](https://gist.githubusercontent.com/VirgilClyne/862db28df04be7523476d10b61b128f2/raw/d29aca3220b859bdbd24d0e9b382a9b92bfe63e3/response.dev.bundle.js) 与其协议、降水摘要和起止计算。上游授权见 LICENSE。

`python3 build-local.py <下载的上游构建>` 验证 SHA-256 后生成基础脚本，`python3 build-wk3-compat.py` 生成兼容脚本；`node --test test-replay.mjs` 用模拟 Surge 回放 JSON 与 WK3 FlatBuffer。真机卡片及推送待验证。
