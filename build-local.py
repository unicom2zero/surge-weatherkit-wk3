"""Reproduce the adaptation from the pinned public NSRingo development bundle."""
from hashlib import sha256
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
src = Path(sys.argv[1]).read_bytes()
expected = "74eb02e3eabf9a68b5bd973f100e49f2a08a679742dd76d4ed391c61b24a5ae1"
if sha256(src).hexdigest() != expected:
    raise SystemExit("Wrong upstream bundle digest")
anchor = b"/***************** Processing *****************/\n!(async () => {"
if src.count(anchor) != 1:
    raise SystemExit("Unexpected upstream entry point")
body = src.split(anchor, 1)[0]
needle = b"patch[name] = result;"
if body.count(needle) != 1:
    raise SystemExit("Unexpected WK3 FlatBuffer write-back")
body = body.replace(needle, b"patch[name] = normalizeLocalWK3(name, result, original);")
for old, new in [
    (b'await replaceWeather("airQuality", product => InjectAirQuality(product, Settings, Caches, enviroments));',
     b'await replaceWeather("airQuality", product => injectLocalUSAQI(product, enviroments, false, Settings));'),
    (b'patch.airQuality = await InjectAirQuality(body.airQuality, Settings, Caches, enviroments);',
     b'await replaceWeather("airQuality", product => injectLocalUSAQI(product, enviroments, true, Settings));'),
]:
    if body.count(old) != 1:
        raise SystemExit("Unexpected WK3 AQI dispatch")
    body = body.replace(old, new)
json_guard = b"if (result?.metadata && result.metadata.temporarilyUnavailable !== true) {"
if body.count(json_guard) != 1:
    raise SystemExit("Unexpected WK3 JSON write-back")
body = body.replace(json_guard, b'if (result?.metadata && result.metadata.temporarilyUnavailable !== true && (name !== "airQuality" || JSON.stringify(result) !== JSON.stringify(original))) {')
# WK3 backfill uses the same upstream provider and codec, with bounded inputs.
for old, new in [
    (b'await replaceWeather("forecastNextHour", product => InjectForecastNextHour(product, Settings, enviroments));',
     b'await replaceWeather("forecastNextHour", product => injectLocalNextHour(product, Settings, enviroments, providerParameters));'),
    (b'await replaceWeather("forecastNextHour", InjectForecastNextHour);',
     b'await replaceWeather("forecastNextHour", product => injectLocalNextHour(product, Settings, enviroments, providerParameters));'),
    (b'(name !== "airQuality" || JSON.stringify(result) !== JSON.stringify(original))',
     b'(!["airQuality", "forecastNextHour"].includes(name) || JSON.stringify(result) !== JSON.stringify(original))'),
]:
    if body.count(old) != 1:
        raise SystemExit("Unexpected next-hour dispatch")
    body = body.replace(old, new)

import re
def patch_minutely(match):
    method = match.group()
    old_fetch = b'await fetch(request).then(response => JSON.parse(response?.body ?? "{}"))'
    if method.count(old_fetch) != 1:
        raise SystemExit("Unexpected minute provider fetch")
    method = method.replace(old_fetch, b'await fetchLocalMinutes(request)')
    method = method.replace(b'Console.error(`Minutely: ${error}`);', b'Console.warn("Minutely", "Data unavailable");')
    method = method.replace(b'const timeStamp = (Date.now() / 1000) | 0;', b'const timeStamp = Math.floor(Date.now() / 1000);')
    if b'precipitation_2h' in method:
        before = b'const metadata = {'
        method = method.replace(before, b"""const minutely = body.result.minutely;
                            if (!Number.isSafeInteger(body.server_time) || typeof minutely.description !== "string" ||
                                !Array.isArray(minutely.precipitation_2h) || minutely.precipitation_2h.length > 120 ||
                                !minutely.precipitation_2h.every(v => Number.isFinite(v) && v >= 0) ||
                                !Array.isArray(minutely.probability) || minutely.probability.length < 3 ||
                                !minutely.probability.every(v => Number.isFinite(v) && v >= 0 && v <= 100)) return;
                            const metadata = {""", 1)
        method = method.replace(
            b'body.result.minutely.probability = body.result.minutely.probability.map(probability => Math.round(probability * 100));',
            b"""// The documented ratio and the served integer-percent formats both exist.
                            const scale = minutely.probability.some(v => v > 1) ? 1 : 100;
                            minutely.probability = minutely.probability.map(v => Math.round(v * scale));
                            const description = await localCaiyunMinuteDescription(this, minutely);""", 1)
        method = method.replace(b'body?.result?.minutely?.description, "mmph"', b'description, "mmph"', 1)
    else:
        method = method.replace(b'const reportedTime =', b"""if (typeof body.updateTime !== "string" || typeof body.summary !== "string" ||
                        !Array.isArray(body.minutely) || body.minutely.length > 25 ||
                        !body.minutely.every(row => /^\\d+(?:\\.\\d+)?$/.test(String(row?.precip)) &&
                            typeof row?.fxTime === "string" && Number.isFinite(Date.parse(row.fxTime)))) return;
                    const reportedTime =""", 1)
        method = method.replace(b'location=${this.longitude},${this.latitude}`', b'location=${this.longitude},${this.latitude}&lang=${this.language}`')
    return method
body, minutely_count = re.subn(rb"    async Minutely\(\) \{.*?^    \}", patch_minutely, body, flags=re.M | re.S)
if minutely_count != 2:
    raise SystemExit("Expected exactly two provider adapters")
# Backfill AQI only with validated raw observation metadata. Respect upstream HTTP status.
for old, new in [
    (b'async CurrentAirQuality(useUsa = true, forcePrimaryPollutant = true) {', b'async CurrentAirQuality(useUsa = true, forcePrimaryPollutant = true, strictObservation = false) {'),
    (b'        // \xe5\xbd\xa9\xe4\xba\x91\xe5\x9c\xa8\xe4\xb8\x8d\xe6\x94\xaf\xe6\x8c\x81\xe4\xbd\x8d\xe7\xbd\xae\xe6\x97\xb6 usa \xe6\x8f\x8f\xe8\xbf\xb0\xe4\xb8\xba\xe7\xa9\xba\xe5\xad\x97\xe7\xac\xa6\xe4\xb8\xb2\xe3\x80\x82', b'        // v2.6 returns location in [latitude,longitude] order. The realtime\n        // API may omit a separate AQI observation time; server_time is a report timestamp.\n        let localAQReport, localReportedOnly = false;\n        if (strictObservation) {\n            const rawAQ = realtime.result?.realtime?.air_quality;\n            const now = Math.floor(Date.now() / 1000);\n            const location = realtime.location;\n            if (!Array.isArray(location) || location.length < 2 ||\n                !Number.isFinite(location[0]) || !Number.isFinite(location[1]) ||\n                Math.abs(location[0] - Number(this.latitude)) > 0.1 ||\n                Math.abs(location[1] - Number(this.longitude)) > 0.1) {\n                console.log("[WK3 AQI v1.2.5] \xe6\x95\xb0\xe6\x8d\xae\xe4\xbd\x8d\xe7\xbd\xae\xe4\xb8\x8d\xe7\xac\xa6");\n                return failedAirQuality;\n            }\n            if (typeof rawAQ?.description?.usa !== "string" || !rawAQ.description.usa.trim()) {\n                console.log("[WK3 AQI v1.2.5] \xe5\x9c\xb0\xe7\x82\xb9\xe6\x97\xa0\xe5\x8f\xaf\xe7\x94\xa8\xe7\xbe\x8e\xe6\xa0\x87 AQI");\n                return failedAirQuality;\n            }\n            localReportedOnly = rawAQ.obs_time == null;\n            localAQReport = localReportedOnly ? realtime.server_time : rawAQ.obs_time;\n            const reported = localAQIObservationTime(localAQReport);\n            if (!Number.isSafeInteger(reported) || reported < now - (localReportedOnly ? 300 : 7200) ||\n                reported > now + 120) {\n                console.log("[WK3 AQI v1.2.5] \xe5\xae\x9e\xe5\x86\xb5\xe6\x97\xb6\xe9\x97\xb4\xe7\xbc\xba\xe5\xa4\xb1\xe3\x80\x81\xe8\xbf\x87\xe6\x9c\x9f\xe6\x88\x96\xe5\xbc\x82\xe5\xb8\xb8");\n                return failedAirQuality;\n            }\n        }\n\n        // \xe5\xbd\xa9\xe4\xba\x91\xe5\x9c\xa8\xe4\xb8\x8d\xe6\x94\xaf\xe6\x8c\x81\xe4\xbd\x8d\xe7\xbd\xae\xe6\x97\xb6 usa \xe6\x8f\x8f\xe8\xbf\xb0\xe4\xb8\xba\xe7\xa9\xba\xe5\xad\x97\xe7\xac\xa6\xe4\xb8\xb2\xe3\x80\x82'),
    (b'metadata: this.#Metadata(realtime.result.realtime.air_quality.obs_time, realtime.location),', b'metadata: this.#Metadata(strictObservation ? localAQReport : realtime.result.realtime.air_quality.obs_time, realtime.location),\n            ...(localReportedOnly ? {localReportedOnly:true} : {}),'),
]:
    if body.count(old) != 1:
        raise SystemExit("Unexpected AQI provider")
    body = body.replace(old, new)
start = body.index(b"    async #RealTime() {")
end = body.index(b"    async Minutely()", start)
fragment = body[start:end]
old_fetch = b'await fetch(request).then(response => JSON.parse(response?.body ?? "{}"))'
new_fetch = b'await fetch(request).then(response => Number(response?.statusCode ?? response?.status) === 200 ? JSON.parse(response?.body ?? "{}") : {})'
if fragment.count(old_fetch) != 1:
    raise SystemExit("Unexpected realtime provider fetch")
body = body[:start] + fragment.replace(old_fetch, new_fetch) + body[end:]

(HERE / "weatherkit-wk3-local.js").write_bytes(
    body + (HERE / "local-entry.js.txt").read_bytes()
)
