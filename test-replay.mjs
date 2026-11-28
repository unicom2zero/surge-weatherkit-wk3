import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const script = readFileSync(new URL('./weatherkit-wk3-local.js', import.meta.url), 'utf8');
const moduleText = readFileSync(new URL('./WeatherKit-WK3-local.sgmodule', import.meta.url), 'utf8');
const rule = moduleText.split('\n').find(line => line.startsWith('iRingo-WK3-Local = '));
const matcher = new RegExp(rule.match(/pattern=([^,]+)/)[1]);
const args = rule.match(/argument="([^"]+)"/)[1];
const url = 'https://weatherkit.apple.com/api/v3/weather/zh-Hans-CN/30/120?dataSets=currentWeather,weatherAlerts';
const responseJSON = { currentWeather: {metadata:{providerName:'Apple',temporarilyUnavailable:false},temperature:20,conditionCode:'RAIN',retainedField:42}, airQuality:{index:31,scale:"HJ6332012",metadata:{providerName:"Apple",temporarilyUnavailable:false},pollutants:[]}, weatherAlerts:{alerts:[]} };
const weather = {status:'ok',result:{realtime:{status:'ok',cloudrate:0.25,skycon:'CLEAR_DAY',humidity:0.65,precipitation:{local:{intensity:0}},pressure:101300,temperature:27,apparent_temperature:28,visibility:10,wind:{direction:90,speed:3}}},location:[120,30]};

const date="2026-11-28T08:00:00+08:00";
const epoch=Date.parse(date)/1000;
const daily={status:"ok",skycon:[{date,value:"CLOUDY"}],skycon_08h_20h:[{value:"CLEAR_DAY"}],skycon_20h_32h:[{value:"CLOUDY"}],humidity:[{max:.8,min:.4}],precipitation:[{probability:60}],temperature:[{max:32,min:20}],visibility:[{max:10,min:5}],cloudrate:[{avg:.6}]};
const hourly={status:"ok",skycon:[{datetime:date,value:"CLOUDY"}],cloudrate:[{value:.6}],humidity:[{value:.6}],precipitation:[{value:1.2,probability:60}],pressure:[{value:101300}],temperature:[{value:25}],apparent_temperature:[{value:27}],visibility:[{value:10}],wind:[{direction:90,speed:3}]};
weather.result.realtime.air_quality = {obs_time:date, description:{usa:"Moderate",chn:"优"},aqi:{usa:87,chn:31},pm25:22,pm10:29,o3:55,no2:20,so2:7,co:0.5};
weather.result.daily=daily;
weather.result.hourly=hourly;

async function run({ requestUrl=url, binary=false, jsonBytes=false, broken=false, winds, missingUSAQI=false, responseText=JSON.stringify(responseJSON), failed=false, status=200, media }={}) {
    const providerResponse = structuredClone(weather);
    if (missingUSAQI) delete providerResponse.result.realtime.air_quality.aqi.usa;
    if (winds) {
        providerResponse.result.realtime.wind.direction = winds.realtime;
        providerResponse.result.hourly.wind[0].direction = winds.hourly;
        for (const key of ["wind_08h_20h", "wind_20h_32h"])
            providerResponse.result.daily[key] = [{avg:{direction:winds.daily,speed:2},max:{speed:4}}];
    }
    const providers = [];
    const logs = [];
    const scope = vm.createContext({
        URL, URLSearchParams, TextDecoder, TextEncoder,
        setTimeout, clearTimeout,
        console:{log:(...v)=>logs.push(v),warn:(...v)=>logs.push(v),error:(...v)=>logs.push(v)},
        $environment:{'surge-version':'test'},
        $persistentStore:{read:()=>null,write:()=>true},
        $script:{startTime:Date.now()/1000},
        $request:{method:'GET',url:requestUrl,headers:{Accept:'application/vnd.apple.flatbuffer;messageType=WK3.Weather'}},
        $response:{status,headers:{'Content-Type': media ?? (binary ? 'application/vnd.apple.flatbuffer;messageType=WK3.Weather' : 'application/json'),'Content-Length':'123','Content-Encoding':'gzip',ETag:'original'},body:responseText},
        $argument:args,
        $httpClient:{get:(request, cb)=>{
            const u = new URL(request.url);
            providers.push(u.hostname);
            assert.equal(u.hostname,'api.caiyunapp.com','mock only: no unrelated destination');
            if (failed) cb('synthetic network error');
            else cb(null,{status:200,headers:{'Content-Type':'application/json'}},JSON.stringify(providerResponse));
        }},
    });
    const setup = binary ? (broken ? '$response.body = Uint8Array.of(1,2,3).buffer;\n' : `{
        const b = new Builder(4096);
        const h = Ae.Codec.encode("HourlyForecastData", b, {hours:[{forecastStart:${epoch},temperature:21,windDirection:120,conditionCode:["CLOUDY"],precipitationAmount:{expected:2.5,minimum:2,maximum:3}}]});
        const d = Ae.Codec.encode("DailyForecastData", b, {days:[{forecastStart:${epoch},temperatureMax:29,daytimeForecast:{windDirection:100},conditionCode:["CLOUDY"]}]});
        const a = Ae.Codec.encode("AirQuality", b, { index: 31, scale:"HJ6332012", metadata:{providerName:"Apple",temporarilyUnavailable:false}, pollutants:[] });
        const c = Ae.Codec.encode("CurrentWeatherData", b, { temperature:20, windDirection:140, conditionCode:["CLOUDY"] });
        Ae.Weather.startWeather(b);
        Ae.Weather.addAirQuality(b,a);
        Ae.Weather.addForecastDaily(b,d);
        Ae.Weather.addForecastHourly(b,h);
        Ae.Weather.addCurrentWeather(b,c);
        b.finish(Ae.Weather.endWeather(b));
        $response.body = b.asUint8Array().slice();
    }`) : jsonBytes ? '$response.body = new TextEncoder().encode($response.body);\n' : '';
    const marker = '/***************** Local WK3 entry (November 2026) *****************/';
    const expose = `globalThis.readWK3 = bytes => {
        const root = Ae.Weather.getRootAsWeather(new ByteBuffer(new Uint8Array(bytes)));
        const wk3=Ae.Codec.decode("Weather",root);
        return { temperature:wk3.currentWeather?.temperature, airQuality:wk3.airQuality?.index, scale:wk3.airQuality?.scale, provider:wk3.airQuality?.metadata?.providerName, category:wk3.airQuality?.categoryIndex,
            windNow:wk3.currentWeather?.windDirection, windHourly:wk3.forecastHourly?.hours?.[0]?.windDirection,
            windDaily:wk3.forecastDaily?.days?.[0]?.daytimeForecast?.windDirection,
            condition:wk3.currentWeather?.conditionCode?.[0], daily:wk3.forecastDaily?.days?.[0]?.temperatureMax,
            hourly:wk3.forecastHourly?.hours?.[0]?.temperature, hourlyRain:wk3.forecastHourly?.hours?.[0]?.precipitationAmount?.expected };
    };\n`;
    const step = new Promise((resolve,reject)=>{
        scope.$done=resolve;
        try { vm.runInContext(script.replace(marker, setup+expose+marker),scope,{timeout:3000}); } catch (err) {reject(err);}
    });
    const timer = setTimeout(()=>scope.$done({timeout:true}),3000);
    const result = await step.finally(()=>clearTimeout(timer));
    assert.equal(result.timeout,undefined);
    return {result,providers,logs,scope};
}

test('module matches only HTTPS WK3 weather and keeps alerts out of default edits',()=>{
    assert(matcher.test(url));
    for (const candidate of [url.replace('/v3/','/v2/'),url.replace('weatherkit.apple.com','weatherkit-apple.com'),url.replace('/v3/weather/','/v1/weatherAlerts/'),url.replace('https:','http:')]) assert(!matcher.test(candidate),candidate);
    assert.equal(new URLSearchParams(args).get('DataSets'),'currentWeather,forecastDaily,forecastHourly,airQuality');
});
test('actual patched script changes the current temperature in JSON but leaves air quality and alerts intact',async()=>{
    const {result, providers,logs} = await run();
    assert.equal(typeof result.body,'string',JSON.stringify({providers,logs}));
    const p=JSON.parse(result.body);
    assert.equal(p.currentWeather.temperature,27);
    assert.equal(p.currentWeather.metadata.providerName,'彩云天气');
    assert.equal(p.currentWeather.retainedField,42);
    assert.deepEqual(p.airQuality,responseJSON.airQuality);
    assert.deepEqual(p.weatherAlerts,responseJSON.weatherAlerts);
    assert.deepEqual(providers,['api.caiyunapp.com']);
    assert.equal(result.headers['Content-Length'],undefined);
    assert.equal(result.headers.ETag,undefined);
});
test('Surge binary-body-mode JSON input is decoded and rewritten as JSON',async()=>{
    const {result}=await run({jsonBytes:true});
    assert.equal(JSON.parse(result.body).currentWeather.temperature,27);
});
test('actual patched script rewrites WK3 FlatBuffer but preserves the unrelated AQ root', async()=>{
    const {result,providers,logs,scope}=await run({binary:true});
    assert.equal(Object.prototype.toString.call(result.body),'[object Uint8Array]',JSON.stringify({providers,logs}));
    const p=scope.readWK3(result.body);
    assert.equal(p.temperature,27);
    assert.equal(p.airQuality,31);
    assert.equal(p.condition,'CLEAR');
    assert.deepEqual(providers,['api.caiyunapp.com']);
});
test('binary daily/hourly temperatures are replaced but an incompatible hourly precipitation scalar preserves the Apple range', async()=>{
    const requestUrl=url.replace('currentWeather,weatherAlerts','forecastDaily,forecastHourly');
    const {result,providers,logs,scope}=await run({binary:true,requestUrl});
    assert.ok(result.body,JSON.stringify({providers,logs}));
    const p=scope.readWK3(result.body);
    assert.equal(p.daily,32,JSON.stringify({p,logs}));
    assert.equal(p.hourly,25,JSON.stringify({p,logs}));
    assert.equal(p.hourlyRain,2.5);
    assert.equal(p.temperature,20);
    assert.equal(p.airQuality,31);
    assert.equal(providers.length,2);
});
test('fractional Caiyun wind angles do not reject the three binary WK3 datasets',async()=>{
    const requestUrl=url.replace('currentWeather,weatherAlerts','currentWeather,forecastDaily,forecastHourly');
    const {result,logs,scope}=await run({binary:true,requestUrl,winds:{realtime:82.6,hourly:40.2,daily:12.7}});
    assert.ok(result.body,JSON.stringify(logs));
    const p=scope.readWK3(result.body);
    assert.equal(p.temperature,27);
    assert.equal(p.daily,32);
    assert.equal(p.hourly,25);
    assert.equal(p.windNow,83);
    assert.equal(p.windHourly,40);
    assert.equal(p.windDaily,13);
    assert.equal(p.airQuality,31);
});
test('wind angles outside their semantic range preserve Apple values',async()=>{
    const requestUrl=url.replace('currentWeather,weatherAlerts','currentWeather,forecastDaily,forecastHourly');
    const {result,logs,scope}=await run({binary:true,requestUrl,winds:{realtime:-2,hourly:65536,daily:361}});
    assert.ok(result.body,JSON.stringify(logs));
    const p=scope.readWK3(result.body);
    assert.equal(p.temperature,27);
    assert.equal(p.daily,32);
    assert.equal(p.hourly,25);
    assert.equal(p.windNow,140);
    assert.equal(p.windHourly,120);
    assert.equal(p.windDaily,100);
});
for (const [title,input,providerCount] of [
    ['v2', {requestUrl:url.replace('/v3/','/v2/')},0],
    ['outside CN', {requestUrl:url.replace('zh-Hans-CN','en-US')},0],
    ['unselected products', {requestUrl:url.replace('currentWeather,','')},0],
    ['unsupported content type', {media:'application/octet-stream'},0],
    ['non-200', {status:503},0],
    ['malformed JSON', {responseText:'{'},0],
    ['malformed FlatBuffer', {binary:true,broken:true},0],
    ['provider failure', {failed:true},1],
]) test('original response kept: '+title,async()=>{
    const {result,providers}=await run(input);
    assert.deepEqual(Object.keys(result),[]);
    assert.equal(providers.length,providerCount);
});

test('diagnoses changed assembled fields from the actual delivered binary and excludes sensitive details',async()=>{
    const requestUrl=url.replace('currentWeather,weatherAlerts','currentWeather,forecastDaily,forecastHourly');
    const {result,logs}=await run({binary:true,requestUrl});
    assert.ok(result.body);
    const lines=logs.map(x=>x.join(' ')).filter(x=>x.includes('[WK3 核对]'));
    assert.equal(lines.length,1);
    for(const name of ['实况','逐小时','逐日']) assert.match(lines[0],new RegExp(name+':已改写.*彩云天气'));
    assert.match(lines[0],/20°C→27°C/);
    assert.doesNotMatch(lines[0],/https?:|zh-Hans|forecastStart/);
});
test('does not report follow-on datasets as changed when they were absent',async()=>{
    const {logs}=await run({binary:true});
    const line=logs.map(x=>x.join(' ')).find(x=>x.includes('[WK3 核对]'));
    assert.match(line,/实况:已改写/);
    assert.match(line,/逐小时:未请求/);
    assert.match(line,/逐日:未请求/);
});
test('provider error leaves the product unchanged in diagnostic and real output',async()=>{
    const {result,logs}=await run({binary:true,failed:true});
    assert.deepEqual(Object.keys(result),[]);
    assert.match(logs.map(x=>x.join(' ')).find(x=>x.includes('[WK3 核对]')),/实况:未变化/);
});

test("binary AQI changes the actual index, category, attribution and scale",async()=>{
    const {result,logs,scope}=await run({binary:true,requestUrl:url.replace("currentWeather,weatherAlerts","airQuality")});
    assert.ok(result.body,JSON.stringify(logs));
    const p=scope.readWK3(result.body);
    assert.equal(p.airQuality,87);
    assert.equal(p.scale,"EPA_NowCast");
    assert.equal(p.category,2);
    assert.equal(p.provider,"彩云天气");
    assert.equal(p.temperature,20);
    assert.match(logs.map(x=>x.join(" ")).find(x=>x.includes("[WK3 核对]")),/AQI:已改写.*中国 31→美国 87/);
});
test("US index is also correctly labelled in a JSON WK3 response",async()=>{
    const {result,logs}=await run({requestUrl:url.replace("currentWeather,weatherAlerts","airQuality")});
    assert.ok(result.body,JSON.stringify(logs));
    const p=JSON.parse(result.body).airQuality;
    assert.equal(p.index,87);
    assert.equal(p.scale,"EPA_NowCast");
    assert.equal(p.categoryIndex,2);
});
test("missing US provider reading does not relabel Chinese AQI in the binary",async()=>{
    const {result,logs}=await run({binary:true,missingUSAQI:true,requestUrl:url.replace("currentWeather,weatherAlerts","airQuality")});
    assert.deepEqual(Object.keys(result),[]);
    assert.match(logs.map(x=>x.join(" ")).find(x=>x.includes("[WK3 核对]")),/AQI:未变化.*中国 31→中国 31/);
});
test("all four products can be independently verified in one delivered WK3 response", async()=>{
    const {result,logs,scope}=await run({binary:true, winds:{realtime:82.4,hourly:40.2,daily:12.7}, requestUrl:url.replace("currentWeather,weatherAlerts","currentWeather,forecastDaily,forecastHourly,airQuality")});
    assert.ok(result.body,JSON.stringify(logs));
    const p=scope.readWK3(result.body);
    assert.equal(p.temperature,27);
    assert.equal(p.hourly,25);
    assert.equal(p.daily,32);
    assert.equal(p.airQuality,87);
    assert.equal(p.scale,"EPA_NowCast");
    const line=logs.map(x=>x.join(" ")).find(x=>x.includes("[WK3 核对]"));
    for(const label of ["实况","逐小时","逐日","AQI"]) assert.ok(line.includes(label+":已改写"));
});
test("failed JSON AQI keeps the exact original including formatting",async()=>{
    const {result}=await run({missingUSAQI:true, responseText:JSON.stringify(responseJSON,null,2),requestUrl:url.replace("currentWeather,weatherAlerts","airQuality")});
    assert.deepEqual(Object.keys(result),[]);
});
