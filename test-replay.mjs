import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';


const prefix = 'iRingo-WK3-Local';
const moduleText = readFileSync(new URL('./WeatherKit-WK3-local.sgmodule', import.meta.url), 'utf8');
const rule = moduleText.split('\n').find(line => line.startsWith(prefix+' = '));
const matcher = new RegExp(rule.match(/pattern=([^,]+)/)[1]);
const pin = 'a8c5ea9dc0e9b47b7b877b9710970b761b2b26fd/weatherkit-wk3-compat.js';
const scriptRules = moduleText.split('\n').filter(line=>line.startsWith(prefix+' = ') || line.startsWith('iRingo-WK3-Availability = '));
assert.equal(scriptRules.length,2);
for (const line of scriptRules) assert.ok(line.includes('/'+pin+','));
const script = readFileSync(new URL('./'+pin.split('/')[1], import.meta.url), 'utf8');
const defaults = Object.fromEntries(moduleText.match(/^#!arguments=(.+)$/m)[1].split(',').map(item=>item.split(':')));
assert.equal(moduleText.match(/^#!version=(.+)$/m)[1], '1.2.6');
const argsFor = (name, settings) => moduleText.split('\n').find(line=>line.startsWith(name+' = '))
    .match(/argument="([^"]+)"/)[1].replace(/\{\{\{(\w+)\}\}\}/g, (_, k) => ({...defaults,...settings})[k]);
const args = argsFor(prefix);
const url = 'https://weatherkit.apple.com/api/v3/weather/zh-Hans-CN/30/120?dataSets=currentWeather,weatherAlerts';
const responseJSON = { currentWeather: {metadata:{providerName:'Apple',temporarilyUnavailable:false},temperature:20,conditionCode:'RAIN',retainedField:42}, airQuality:{index:31,scale:"HJ6332012",metadata:{providerName:"Apple",temporarilyUnavailable:false},pollutants:[]}, weatherAlerts:{alerts:[]} };
const weather = {status:'ok',result:{realtime:{status:'ok',cloudrate:0.25,skycon:'CLEAR_DAY',humidity:0.65,precipitation:{local:{intensity:0}},pressure:101300,temperature:27,apparent_temperature:28,visibility:10,wind:{direction:90,speed:3}}},location:[30,120]};

const date="2026-11-28T08:00:00+08:00";
const epoch=Date.parse(date)/1000;
const daily={status:"ok",skycon:[{date,value:"CLOUDY"}],skycon_08h_20h:[{value:"CLEAR_DAY"}],skycon_20h_32h:[{value:"CLOUDY"}],humidity:[{max:.8,min:.4}],precipitation:[{probability:60}],temperature:[{max:32,min:20}],visibility:[{max:10,min:5}],cloudrate:[{avg:.6}]};
const hourly={status:"ok",skycon:[{datetime:date,value:"CLOUDY"}],cloudrate:[{value:.6}],humidity:[{value:.6}],precipitation:[{value:1.2,probability:60}],pressure:[{value:101300}],temperature:[{value:25}],apparent_temperature:[{value:27}],visibility:[{value:10}],wind:[{direction:90,speed:3}]};
weather.result.realtime.air_quality = {obs_time:date, description:{usa:"Moderate",chn:"优"},aqi:{usa:87,chn:31},pm25:22,pm10:29,o3:55,no2:20,so2:7,co:0.5};
weather.result.daily=daily;
weather.result.hourly=hourly;

async function run({ requestUrl=url, binary=false, jsonBytes=false, broken=false, winds, missingUSAQI=false, responseText=JSON.stringify(responseJSON), failed=false, status=200, media, minutely, qFixture, settings, providerStatus=200, providerMalicious=false, nativeMinute=false, observedType, observedOffset=0, aqIndex, obsISO, history, aqPoint, clock, appleSlots=[], dayParts=[], additionalUnknown=false, showerCard=false, cardTitle='Showers in your area', cardBody='Showers expected from 12:00 tomorrow to 01:00 星期五.', extraCardBody=null, appleAQI='present', missingObs=false, providerLocation, invalidPollutants=false, providerServerTime, blankUSDescription=false }={}) {
    const providerResponse = structuredClone(weather);
    if (aqIndex !== undefined) providerResponse.result.realtime.air_quality.aqi.usa = aqIndex;
    if (obsISO != null) providerResponse.result.realtime.air_quality.obs_time = obsISO;
    if (missingObs) delete providerResponse.result.realtime.air_quality.obs_time;
    if (providerServerTime !== undefined) providerResponse.server_time=providerServerTime;
    if (blankUSDescription) providerResponse.result.realtime.air_quality.description.usa="";
    if (providerLocation) providerResponse.location=providerLocation;
    if (invalidPollutants) for(const k of ['co','no2','so2','o3','pm25','pm10']) providerResponse.result.realtime.air_quality[k]=-1;

    if (aqPoint) requestUrl = requestUrl.replace("/30/120?",aqPoint);
    if (missingUSAQI) delete providerResponse.result.realtime.air_quality.aqi.usa;
    if (winds) {
        providerResponse.result.realtime.wind.direction = winds.realtime;
        providerResponse.result.hourly.wind[0].direction = winds.hourly;
        for (const key of ["wind_08h_20h", "wind_20h_32h"])
            providerResponse.result.daily[key] = [{avg:{direction:winds.daily,speed:2},max:{speed:4}}];
    }
    const paths = [];
    const availability = requestUrl.includes('/api/v1/availability/');
    const stamp = Math.floor(Date.now()/60000)*60;
    if (minutely) {
        providerResponse.server_time = stamp + (minutely.offset ?? 0);
        providerResponse.result.minutely = {
            status:'ok', description:'未来一小时有雨', probability:[.8,.8,.8,.8],
            precipitation_2h:Array.from({length:120},(_,i)=>i>=8 && i<=39 ? 3 : 0), ...minutely,
        };
    }
    if (observedType) {
        providerResponse.server_time = stamp + observedOffset;
        providerResponse.result.realtime.skycon = observedType;
        providerResponse.result.realtime.precipitation.local.intensity = 0.39;
    }
    const providers = [];
    const logs = [];
    const scope = vm.createContext({
        URL, URLSearchParams, TextDecoder, TextEncoder,
        Date: clock == null ? Date : class extends Date {
            constructor(...values) { super(...(values.length ? values : [clock])); }
            static now() {return clock;}
        },
        setTimeout, clearTimeout,
        console:{log:(...v)=>logs.push(v),warn:(...v)=>logs.push(v),error:(...v)=>logs.push(v)},
        $environment:{'surge-version':'test'},
        $persistentStore:history ?? {read:()=>null,write:()=>true},
        $script:{startTime:Date.now()/1000},
        $request:{method:'GET',url:requestUrl,headers:{Accept:'application/vnd.apple.flatbuffer;messageType=WK3.Weather'}},
        $response:{status,headers:{'Content-Type': media ?? (binary ? 'application/vnd.apple.flatbuffer;messageType=WK3.Weather' : 'application/json'),'Content-Length':'123','Content-Encoding':'gzip',ETag:'original'},body:responseText},
        $argument:argsFor(availability ? 'iRingo-WK3-Availability' : prefix, settings),
        $httpClient:{get:(request, cb)=>{
            const u = new URL(request.url);
            providers.push(u.hostname);
            paths.push(u);
            assert.ok(['api.caiyunapp.com','demo.xy.qweatherapi.com'].includes(u.hostname),'mock only: no unrelated destination');
            if (failed) cb('synthetic network error');
            else {
                if (u.pathname.endsWith("/realtime") && observedType) providerResponse.server_time = stamp + observedOffset;
            else if (minutely) providerResponse.server_time = stamp + (minutely.offset ?? 0);
            const body = u.hostname.endsWith('qweatherapi.com') ? qFixture(stamp) : providerResponse;
                if (u.pathname.endsWith('/minutely') || u.hostname.endsWith('qweatherapi.com')) {
                    assert.equal(request.timeout,3);
                    assert.equal(request["auto-redirect"],false);
                    if (u.hostname.endsWith('qweatherapi.com')) assert.equal(request.headers["X-QW-Api-Key"],"demo_testKey");
                }
                cb(null,{status:providerStatus,headers:{'Content-Type':'application/json'}},
                    providerMalicious ? 'bad secret input' : JSON.stringify(body));
            }
        }},
    });
    const setup = binary ? (broken ? '$response.body = Uint8Array.of(1,2,3).buffer;\n' : `{
        const b = new Builder(4096);
        const h = Ae.Codec.encode("HourlyForecastData", b, {hours:[{unknown26:${JSON.stringify(appleSlots[2]??null)},forecastStart:${epoch},temperature:21,windDirection:120,conditionCode:["CLOUDY"],precipitationAmount:{expected:2.5,minimum:2,maximum:3}}]});
        const d = Ae.Codec.encode("DailyForecastData", b, {days:[{unknown36:${JSON.stringify(appleSlots[1]??null)},forecastStart:${epoch},temperatureMax:29,daytimeForecast:{windDirection:100,unknown30:${JSON.stringify(dayParts[0]??null)}},overnightForecast:{unknown30:${JSON.stringify(dayParts[1]??null)}},restOfDayForecast:{unknown30:${JSON.stringify(dayParts[2]??null)}},conditionCode:["CLOUDY"]}]});
        const aqFixture=${JSON.stringify(appleAQI)};
        const a=aqFixture==='absent'?0:Ae.Codec.encode("AirQuality",b,aqFixture==='unavailable'?
            {metadata:{providerName:"Apple",temporarilyUnavailable:true},pollutants:[]}:
            {index:31,scale:"HJ6332012",metadata:{providerName:"Apple",temporarilyUnavailable:false},pollutants:[]});
        let c;
        if (${additionalUnknown}) {
            const n = Ae.Schema.tables.CurrentWeatherData.length;
            b.startObject(n+1); b.addFieldInt8(n, 7, 0); c = b.endObject();
        } else {
            c = Ae.Codec.encode("CurrentWeatherData", b, { unknown34:${JSON.stringify(appleSlots[0]??null)}, temperature:20, windDirection:140, conditionCode:["CLOUDY"] });
        }
        const n = ${nativeMinute} ? Ae.Codec.encode("NextHourForecastData",b,{
            metadata:{providerName:"Apple", temporarilyUnavailable:false},
            forecastStart:${stamp}, forecastEnd:${stamp + 3600},
            minutes:[{startTime:${stamp},precipitationIntensity:1}],
        }) : 0;
        let card=0;
        if (${showerCard}) {
            const title=b.createString(${JSON.stringify(cardTitle)}), lang=b.createString("zh-CN");
            const cards=[${JSON.stringify(cardBody)}];
            if(${extraCardBody!==null})cards.push(${JSON.stringify(extraCardBody)});
            const items=cards.map((text,i)=>{
                const description=b.createString(text);
                b.startObject(7);b.addFieldOffset(3,title,0);b.addFieldOffset(4,description,0);
                b.addFieldInt32(1,1798084800+i*3600,0); b.addFieldInt32(2,1798131600+i*3600,0);
                return b.endObject();
            });
            b.startVector(4,items.length,4);
            for(let i=items.length-1;i>=0;i--)b.addOffset(items[i]);
            const events=b.endVector();
            b.startObject(3);b.addFieldOffset(1,lang,0);b.addFieldOffset(2,events,0);card=b.endObject();
        }
        if(card){b.startObject(16);b.addFieldOffset(15,card,0);} else Ae.Weather.startWeather(b);
        if (n) Ae.Weather.addForecastNextHour(b,n);
        if(a) Ae.Weather.addAirQuality(b,a);
        Ae.Weather.addForecastDaily(b,d);
        Ae.Weather.addForecastHourly(b,h);
        Ae.Weather.addCurrentWeather(b,c);
        b.finish(Ae.Weather.endWeather(b));
        $response.body = b.asUint8Array().slice();
    }`) : jsonBytes ? '$response.body = new TextEncoder().encode($response.body);\n' : '';
    const marker = '/***************** Local WK3 entry (November 2026) *****************/';
    const expose = `globalThis.readSlot15 = (bytes,index=0) => {
        const a=new Uint8Array(bytes), d=new DataView(a.buffer,a.byteOffset,a.byteLength);
        const field=(p,i)=>{const v=p-d.getInt32(p,true);return (4+i*2>=d.getUint16(v,true))?0:p+d.getUint16(v+4+i*2,true);};
        const ptr=p=>p+d.getUint32(p,true), str=p=>new TextDecoder().decode(a.slice(p+4,p+4+d.getUint32(p,true)));
        const root=d.getUint32(0,true), card=ptr(field(root,15)), items=ptr(field(card,2)), event=ptr(items+4+4*index);
        return [str(ptr(field(event,3))),str(ptr(field(event,4))),d.getUint32(field(event,1),true),d.getUint32(field(event,2),true)];
    };
    globalThis.readSelected = bytes => WeatherKit3.decodeWithReport(new ByteBuffer(new Uint8Array(bytes)),["airQuality","currentWeather"]);
    globalThis.readWK3 = bytes => {
        const root = Ae.Weather.getRootAsWeather(new ByteBuffer(new Uint8Array(bytes)));
        const wk3=Ae.Codec.decode("Weather",root);
        return { partSlots:["daytimeForecast","overnightForecast","restOfDayForecast"].map(key=>wk3.forecastDaily?.days?.[0]?.[key]?.unknown30), appleSlots:[wk3.currentWeather?.unknown34,wk3.forecastDaily?.days?.[0]?.unknown36,wk3.forecastHourly?.hours?.[0]?.unknown26], temperature:wk3.currentWeather?.temperature, airQuality:wk3.airQuality?.index, yesterday:wk3.airQuality?.previousDayComparison, minute:wk3.forecastNextHour, scale:wk3.airQuality?.scale, provider:wk3.airQuality?.metadata?.providerName, category:wk3.airQuality?.categoryIndex, aqMetadata:wk3.airQuality?.metadata, aqPollutants:wk3.airQuality?.pollutants,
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
    return {result,providers,logs,scope,paths};
}

test('module matches only HTTPS WK3 weather and keeps alerts out of default edits',()=>{
    assert(matcher.test(url));
    for (const candidate of [url.replace('/v3/','/v2/'),url.replace('weatherkit.apple.com','weatherkit-apple.com'),url.replace('/v3/weather/','/v1/weatherAlerts/'),url.replace('https:','http:')]) assert(!matcher.test(candidate),candidate);
    assert.equal(new URLSearchParams(args).get('DataSets'),'currentWeather,forecastDaily,forecastHourly,airQuality,forecastNextHour');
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

const minuteURL = url.replace('currentWeather,weatherAlerts','forecastNextHour');
const availabilityURL = url.replace('/api/v3/weather/','/api/v1/availability/').split('?')[0];
test('CN availability advertises only forecastNextHour and preserves all Apple capabilities', async()=>{
    const {result,providers}=await run({requestUrl:availabilityURL,jsonBytes:true,responseText:'["airQuality","futureCapability"]'});
    assert.deepEqual(JSON.parse(result.body),["airQuality","futureCapability","forecastNextHour"]);
    assert.equal(result.headers["Cache-Control"],"no-store");
    assert.deepEqual(providers,[]);
});
for (const [label, input] of [
    ['already present',{responseText:'["forecastNextHour","foo"]'}],
    ['unknown shape',{responseText:'{"capabilities":[]}'}],
    ['disabled',{settings:{nextHourProvider:'WeatherKit'}}],
    ['out of scope',{requestUrl:availabilityURL+'?country=US'}],
    ['ambiguous locale',{requestUrl:availabilityURL.replace('zh-Hans-CN','zh-Hans')}],
    ['invalid coordinates',{requestUrl:availabilityURL.replace('/30/','/130/')}],
    ['non-200',{status:403}],
    ['QWeather without credentials',{settings:{nextHourProvider:'QWeather'}}],
]) test('availability unchanged: '+label, async()=>{
    const {result,providers}=await run({requestUrl:availabilityURL,responseText:'["currentWeather"]',...input});
    assert.deepEqual(Object.keys(result),[]);
    assert.equal(providers.length,0);
});
test('Caiyun: WK3 binary backfills minute data with the upstream enum vector; AQI and weather still rewrite', async()=>{
    const {result,scope,logs,paths}=await run({requestUrl:minuteURL+',currentWeather,airQuality',binary:true,minutely:{}});
    assert.ok(result.body,JSON.stringify(logs));
    const body=scope.readWK3(result.body);
    const data=body.minute;
    assert.equal(data.metadata.providerName,'彩云天气');
    assert.equal(data.metadata.latitude,30);
    assert.equal(data.metadata.longitude,120);
    assert.equal(data.minutes.length,85);
    assert.equal(data.forecastEnd-data.forecastStart,85*60);
    assert.ok(data.minutes[9].precipitationIntensity>0);
    assert.equal(data.minutes[9].precipitationChance,80);
    assert.ok(data.summary.some(row=>row.condition.includes('RAIN')));
    assert.ok(data.condition.some(row=>row.forecastToken==='START' || row.forecastToken==='START_STOP'));
    assert.equal(body.airQuality,87);
    assert.equal(body.temperature,27);
    assert.equal(paths.filter(u=>u.pathname.endsWith('/minutely')).length,1);
    const log=logs.map(x=>x.join(' ')).find(x=>x.includes('[WK3 核对]'));
    assert.match(log,/分钟降水:已改写.*85 条.*有降水/);
    assert.doesNotMatch(log,/https?:\/\/|demo_testKey/);
});
test('Caiyun: JSON preserves scalar minute summary and Apple unrelated fields',async()=>{
    const {result}=await run({requestUrl:minuteURL,minutely:{},jsonBytes:true});
    const p=JSON.parse(result.body);
    assert.ok(p.forecastNextHour.summary.some(row=>row.condition==='RAIN'));
    assert.deepEqual(p.weatherAlerts,responseJSON.weatherAlerts);
});
test('Caiyun: dry data is not converted to rain',async()=>{
    const {result}=await run({requestUrl:minuteURL,minutely:{precipitation_2h:Array(120).fill(0),description:'未来两小时无降水',probability:[0,0,0,0]}});
    const p=JSON.parse(result.body).forecastNextHour;
    assert.ok(p.minutes.every(row=>row.precipitationIntensity===0));
    assert.ok(p.summary.every(row=>row.condition==='CLEAR'));
});
test('keeps existing Apple minute slices without contacting the provider',async()=>{
    for(const binary of [false,true]){
        const {result,providers}=await run({requestUrl:minuteURL,minutely:{},binary,nativeMinute:true,
            responseText:JSON.stringify({forecastNextHour:{metadata:{providerName:'Apple'},minutes:[{precipitationIntensity:1}]}})});
        assert.deepEqual(Object.keys(result),[]);
        assert.equal(providers.length,0);
    }
});
test('backfills temporarily unavailable Apple JSON minute product',async()=>{
    const {result}=await run({requestUrl:minuteURL,minutely:{},
        responseText:'{"forecastNextHour":{"metadata":{"temporarilyUnavailable":true}}}'});
    assert.equal(JSON.parse(result.body).forecastNextHour.metadata.providerName,'彩云天气');
});
for(const [label,input] of [
    ['not requested',{requestUrl:url}],
    ['disabled',{settings:{nextHourProvider:'WeatherKit'}}],
    ['untrusted QWeather host',{settings:{nextHourProvider:'QWeather',qWeatherHost:'demo.qweatherapi.com.other.com',qWeatherKey:'demo_testKey'}}],
    ['out-of-scope country',{requestUrl:minuteURL+'&country=US'}],
    ['provider non-200',{providerStatus:403}],
    ['missing provider payload',{minutely:undefined}],
    ['provider malformed JSON',{providerMalicious:true}],
    ['provider stale',{minutely:{offset:-3600}}],
    ['provider future',{minutely:{offset:3600}}],
    ['provider negative rain',{minutely:{precipitation_2h:Array(120).fill(-1)}}],
    ['provider short forecast',{minutely:{precipitation_2h:Array(12).fill(0)}}],
    ['provider invalid probability',{minutely:{probability:[0,.4,101,0]}}],
]) test('no minute write: '+label, async()=>{
    const {result, logs,paths}=await run({requestUrl:minuteURL,minutely:{},...input});
    if (label === 'not requested') assert.equal(JSON.parse(result.body).forecastNextHour,undefined);
    else assert.deepEqual(Object.keys(result),[]);
    const log=logs.flat().join(' ');
    assert.doesNotMatch(log,/bad secret input|demo_testKey/);
    if (['not requested','disabled','untrusted QWeather host','out-of-scope country'].includes(label))
        assert.ok(!paths.some(u=>u.pathname.endsWith('/minutely') || u.hostname.endsWith('qweatherapi.com')));
});
test('QWeather: valid 5-minute rain buckets map to WK3 minute rows via upstream',async()=>{
    const {result,paths,scope,logs}=await run({requestUrl:minuteURL,binary:true,
        settings:{nextHourProvider:'QWeather',qWeatherHost:'demo.xy.qweatherapi.com',qWeatherKey:'demo_testKey'},
        qFixture: stamp=>({code:'200',summary:'未来将有雨',updateTime:new Date(stamp*1000).toISOString(),
            fxLink:'https://www.qweather.com',
            minutely:Array.from({length:24},(_,i)=>({fxTime:new Date((stamp+300+i*300)*1000).toISOString(),
                precip:i>=1&&i<=5?'0.50':'0.0', type:'rain'}))})});
    assert.ok(result.body,JSON.stringify(logs));
    const p=scope.readWK3(result.body).minute;
    assert.equal(p.metadata.providerName,'和风天气');
    assert.equal(p.minutes[5].precipitationIntensity,6);
    assert.equal(p.minutes[6].startTime-p.minutes[5].startTime,60);
    assert.equal(p.forecastStart,p.minutes[0].startTime);
    assert.ok(p.summary.some(r=>r.condition.includes('RAIN')));
    assert.equal(paths[0].searchParams.get('location'), '120.00,30.00');
});

const liveGeneric = {
    description:'未来2小时有降水', probability:[30,30,30,30],
    precipitation_2h:Array.from({length:120},(_,i)=>i<68?0.3914:0),
};
test('served Caiyun whole percentages and generic description use confirmed rain without changing intensity',async()=>{
    const {result,paths,scope,logs}=await run({requestUrl:minuteURL,binary:true,minutely:liveGeneric,observedType:'LIGHT_RAIN'});
    assert.ok(result.body);
    const p=scope.readWK3(result.body).minute;
    assert.equal(p.minutes[5].precipitationChance,30);
    assert.ok(Math.abs(p.minutes[5].precipitationIntensity-0.3914)<0.00001);
    assert.ok(p.summary.some(x=>x.condition.includes('RAIN')));
    assert.equal(paths.length,2);
    assert.match(logs.flat().find(l=>String(l).includes('[WK3 核对]')),/摘要=RAIN/);
});
test('generic nowcast only uses observed snow, never conflates it with rain',async()=>{
    const {result}=await run({requestUrl:minuteURL,minutely:liveGeneric,observedType:'LIGHT_SNOW'});
    const p=JSON.parse(result.body).forecastNextHour;
    assert.ok(p.summary.some(x=>x.condition==='SNOW'));
});
test('no confirmed observed phase does not invent rain',async()=>{
    const {result,paths}=await run({requestUrl:minuteURL,minutely:liveGeneric,observedType:'WIND'});
    assert.deepEqual(Object.keys(result),[]);
    assert.equal(paths.length,2);
});
test('type probe is not used when first minutes are dry',async()=>{
    const {result,paths}=await run({requestUrl:minuteURL,minutely:{...liveGeneric,precipitation_2h:[0,0,0,0,0,...Array(115).fill(0.3914)]},observedType:'LIGHT_RAIN'});
    assert.deepEqual(Object.keys(result),[]);
    assert.equal(paths.length,1);
});
test('type probe rejects older observation, without guessing a phase',async()=>{
    // Independently simulate old realtime without making the minute response itself stale.
    const {result}=await run({requestUrl:minuteURL,minutely:liveGeneric,observedType:'LIGHT_RAIN',observedOffset:-360});
    assert.deepEqual(Object.keys(result),[]);
});

const aqiURL = url.replace('currentWeather,weatherAlerts','airQuality');
const timeYesterday = Date.parse('2026-11-27T12:19:00+08:00');
const timeToday = Date.parse('2026-11-28T12:56:00+08:00');
function persistent() {
    const values=new Map();
    return {values, read:k=>values.get(k)??null, write:(v,k)=>(values.set(k,v),true)};
}
const runAQ = (history, clock, aqIndex, more={}) => run({
    requestUrl:aqiURL, history, clock, aqIndex,
    obsISO:new Date(clock-5*60000).toISOString(), ...more,
});
const jsonAQ = r => JSON.parse(r.result.body).airQuality;
const storedRows = s => JSON.parse(s.values.get('iRingo.WK3.Local.US-AQI-history.v1') ?? '[]');

test('cold start does not invent yesterday; stores only time, opaque point cell, and valid index',async()=>{
    const store=persistent();
    const r=await runAQ(store,timeToday,87);
    assert.equal(jsonAQ(r).index,87);
    assert.equal(jsonAQ(r).previousDayComparison,'UNKNOWN');
    assert.equal(storedRows(store).length,1);
    assert.match(storedRows(store)[0][0],/^[0-9a-f]{16}$/);
    assert.equal(storedRows(store)[0][2],87);
    assert.equal(r.providers.length,1);
    assert.doesNotMatch(JSON.stringify(storedRows(store)),/https?:|30\.000|120\.000/);
});
for(const [past,today,expected] of [[110,87,'BETTER'],[35,87,'WORSE'],[72,87,'SAME']]){
    test('WK3 yesterday '+expected+' compares US categories at same point/hour',async()=>{
        const history=persistent();
        await runAQ(history,timeYesterday,past,{binary:true});
        const current=await runAQ(history,timeToday,today,{binary:true});
        const p=current.scope.readWK3(current.result.body);
        assert.equal(p.yesterday,expected);
        assert.equal(p.airQuality,today);
        assert.equal(p.scale,'EPA_NowCast');
        assert.equal(current.providers.length,1);
        assert.equal(storedRows(history).length,2);
    });
}
test('JSON writes a verified local US comparison and exposes it in safe diagnostics',async()=>{
    const h=persistent();
    await runAQ(h,timeYesterday,29);
    const r=await runAQ(h,timeToday,90);
    assert.equal(jsonAQ(r).previousDayComparison,'WORSE');
    assert.match(r.logs.flat().find(x=>String(x).includes('[WK3 核对]')),/昨日对比=较昨日变差/);
});
for(const [name, extra] of [
    ['different location',{aqPoint:'/31/120?'}],
    ['different local hour',{clock:timeToday+3600000,obsISO:new Date(timeToday+3600000).toISOString()}],
    ['feature off',{settings:{aqiYesterday:'false'}}],
]) test('does not compare or borrow yesterday from '+name,async()=>{
    const h=persistent();
    await runAQ(h,timeYesterday,130);
    const r=await runAQ(h,timeToday,40,extra);
    assert.equal(jsonAQ(r).previousDayComparison,'UNKNOWN');
    assert.equal(storedRows(h).length,name==='feature off'?1:2);
});
test('invalid observation timestamps do not seed the cache',async()=>{
    const h=persistent();
    for(const obs of ['n/a','2026-11-26T12:30:00+08:00','2026-11-28T13:30:00+08:00']){
        const r=await runAQ(h,timeToday,90,{obsISO:obs});
        assert.equal(jsonAQ(r).previousDayComparison,'UNKNOWN');
        assert.equal(storedRows(h).length,0);
    }
});
test('out-of-order reads cannot replace a newer sample in its hour; expired rows are pruned',async()=>{
    const h=persistent();
    await runAQ(h,timeYesterday-72*3600000,30);
    await runAQ(h,timeYesterday+18*60000,135);
    await runAQ(h,timeYesterday+20*60000,25,{obsISO:new Date(timeYesterday-5*60000).toISOString()});
    assert.deepEqual(storedRows(h).map(row=>row[2]),[135]);
    assert.equal(jsonAQ(await runAQ(h,timeToday,55)).previousDayComparison,'BETTER');
});
test('cache read failure never interrupts today’s AQI',async()=>{
    const r=await runAQ({read:k=>{if(k.includes('US-AQI'))throw Error();return null;},write:()=>false},timeToday,80);
    assert.equal(jsonAQ(r).index,80);
    assert.equal(jsonAQ(r).previousDayComparison,'UNKNOWN');
});

const aqiHistoryLog = r => r.logs.flat().find(x=>String(x).includes('[WK3 昨日 AQI v1.2.6]'));
test('yesterday diagnostics distinguish cold cache and successful storage without exposing location',async()=>{
    const h=persistent();
    const r=await runAQ(h,timeToday,87);
    assert.match(aqiHistoryLog(r),/缓存=空；有效记录=0；同点记录=0；昨日同小时记录=0；观测小时=12时；写入=成功；无有效历史样本/);
    assert.doesNotMatch(aqiHistoryLog(r),/https?:|[a-f0-9]{16}|30\.000|120\.000/);
});
test('yesterday diagnostics distinguish wrong point and hour, without borrowing data',async()=>{
    const h=persistent();
    await runAQ(h,timeYesterday,130,{aqPoint:'/31/120?'});
    const r=await runAQ(h,timeToday,40);
    assert.match(aqiHistoryLog(r),/同点记录=0；昨日同小时记录=1.*无同点历史样本/);
    const s=await runAQ(h,timeToday+3600000,40);
    assert.match(aqiHistoryLog(s),/同点记录=1；昨日同小时记录=0.*无昨日同小时样本/);
    assert.equal(jsonAQ(s).previousDayComparison,'UNKNOWN');
});
test('yesterday diagnostics distinguish date and point intersection and report match',async()=>{
    const h=persistent();
    await runAQ(h,timeYesterday,130,{aqPoint:'/31/120?'});
    await runAQ(h,timeToday-3600000,65);
    const r=await runAQ(h,timeToday,40);
    assert.match(aqiHistoryLog(r),/同点记录=1；昨日同小时记录=1.*昨日同小时样本与地点不匹配/);
    assert.equal(jsonAQ(r).previousDayComparison,'UNKNOWN');
    const match=persistent();
    await runAQ(match,timeYesterday,130);
    const success=await runAQ(match,timeToday,40,{binary:true});
    assert.match(aqiHistoryLog(success),/匹配成功/);
    assert.equal(success.scope.readWK3(success.result.body).yesterday,'BETTER');
});
test('yesterday diagnostics distinguish disabled comparison and invalid time',async()=>{
    const h=persistent();
    assert.match(aqiHistoryLog(await runAQ(h,timeToday,90,{settings:{aqiYesterday:'false'}})),/参数未开启/);
    assert.match(aqiHistoryLog(await runAQ(h,timeToday,90,{obsISO:'n/a'})),/观测时间缺失、过期或异常/);
    assert.equal(storedRows(h).length,0);
});
test('yesterday diagnostics distinguish read and write errors, retaining current AQI',async()=>{
    const badRead={read:k=>{if(k.includes('US-AQI'))throw Error();return null;},write:()=>false};
    const read=await runAQ(badRead,timeToday,80);
    assert.match(aqiHistoryLog(read),/缓存读取异常/);
    const write=await runAQ({read:()=>null,write:()=>false},timeToday,80);
    assert.match(aqiHistoryLog(write),/写入=未确认成功/);
    const malformed=await runAQ({read:k=>k.includes('US-AQI')?'not json':null,write:()=>true},timeToday,80);
    assert.match(aqiHistoryLog(malformed),/缓存=格式异常/);
    assert.equal(jsonAQ(read).index,80);
    assert.equal(jsonAQ(write).index,80);
});

test('WK3 compatibility: the three known byte fields survive rewriting, including 0 and >127', async()=>{
    const {result, scope} = await run({binary:true, requestUrl:url.replace('currentWeather,weatherAlerts','currentWeather,forecastDaily,forecastHourly'), appleSlots:[201, 0, 255]});
    const p = scope.readWK3(result.body);
    assert.deepEqual(Array.from(p.appleSlots), [201,0,255]);
    assert.deepEqual([p.temperature,p.daily,p.hourly],[27,32,25]);
});
test('WK3 compatibility: absent byte fields remain absent', async()=>{
    const {result, scope} = await run({binary:true});
    assert.deepEqual(Array.from(scope.readWK3(result.body).appleSlots), [undefined,undefined,undefined]);
});
test('WK3 compatibility: an extra unrecognized field still prevents that product from being rewritten', async()=>{
    const {result, logs, providers} = await run({binary:true, additionalUnknown:true, requestUrl:url.replace(/([?&]dataSets=)[^&]*/, '$1currentWeather')});
    assert.ok(JSON.stringify(logs).includes('skip failed dataSet: currentWeather'));
    assert.match(JSON.stringify(logs),/WK3SLOT table=CurrentWeatherData actual=35 supported=34/);
    assert.equal(result.body, undefined);
    assert.deepEqual(providers, []);
});

test('WK3 compatibility: nested day parts keep their distinct Apple bytes during daily rewrite', async()=>{
    const {result, scope, logs} = await run({binary:true, requestUrl:url.replace('currentWeather,weatherAlerts','forecastDaily'), dayParts:[0,255,201]});
    const p = scope.readWK3(result.body);
    assert.equal(p.daily,32);
    assert.deepEqual(Array.from(p.partSlots),[0,255,201]);
    assert.match(JSON.stringify(logs),/逐日:已改写/);
});

test('WK3 hourly reordering preserves only the matching original byte', async()=>{
    const {scope} = await run({binary:true});
    const fixture = `JSON.stringify(normalizeLocalWK3("forecastHourly",
        {hours:[{forecastStart:200,temperature:29,unknown26:17},{forecastStart:300,temperature:30,unknown26:17},{forecastStart:100,temperature:28}]},
        {hours:[{forecastStart:100,unknown26:0},{forecastStart:200,unknown26:255}]}))`;
    assert.deepEqual(JSON.parse(vm.runInContext(fixture,scope)).hours, [
        {forecastStart:200,temperature:29,unknown26:255},
        {forecastStart:300,temperature:30},
        {forecastStart:100,temperature:28,unknown26:0},
    ]);
});


test('verified slot 15 shower card translates and retains Apple times after weather rewrite',async()=>{
    const {result,scope,logs}=await run({binary:true,showerCard:true});
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),["附近有阵雨","预计明天12:00至星期五01:00有阵雨。",1798084800,1798131600]);
    assert.match(JSON.stringify(logs),/中文化阵雨卡片 1 条/);
});
test('unknown weather card remains untouched',async()=>{
    const {result,scope,logs}=await run({binary:true,showerCard:true,cardTitle:"Snow in your area"});
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),["Snow in your area","Showers expected from 12:00 tomorrow to 01:00 星期五.",1798084800,1798131600]);
    assert.doesNotMatch(JSON.stringify(logs),/中文化阵雨卡片/);
});
test('slot 15 translation alone works without requested injectable product',async()=>{
    const {result,scope,providers}=await run({binary:true,showerCard:true,requestUrl:url.replace("currentWeather,weatherAlerts","forecastHighlights")});
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),["附近有阵雨","预计明天12:00至星期五01:00有阵雨。",1798084800,1798131600]);
    assert.deepEqual(providers,[]);
});

test('slot 15 notice is preserved for non-Simplified-Chinese locale',async()=>{
    for(const locale of ['en-US','zh-Hant-TW']){
        const {result,scope,logs}=await run({binary:true,showerCard:true,requestUrl:url.replace('zh-Hans-CN',locale)+'&country=CN'});
        assert.deepEqual(Array.from(scope.readSlot15(result.body ?? scope.$response.body)),['Showers in your area','Showers expected from 12:00 tomorrow to 01:00 星期五.',1798084800,1798131600]);
        assert.doesNotMatch(JSON.stringify(logs),/中文化阵雨卡片/);
    }
});
test('unrecognized shower wording is preserved instead of guessing times',async()=>{
    const cardBody='Showers expected from 12:00 someday to 01:00 星期五.';
    const {result,scope,logs}=await run({binary:true,showerCard:true,cardBody});
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),['Showers in your area',cardBody,1798084800,1798131600]);
    assert.doesNotMatch(JSON.stringify(logs),/中文化阵雨卡片/);
});

for(const [english,chinese] of [
    ['Showers expected until 01:00 tomorrow.','预计阵雨持续至明天01:00。'],
    ['Showers expected until 03:00 tomorrow.','预计阵雨持续至明天03:00。'],
    ['Showers expected until 15:00.','预计阵雨持续至15:00。'],
    ['Showers expected until 00:00.','预计阵雨持续至00:00。'],
    ['Showers expected from 09:00 to 01:00 tomorrow.','预计09:00至明天01:00有阵雨。'],
    ['Showers expected from 17:00 to 01:00 tomorrow.','预计17:00至明天01:00有阵雨。'],
]){
    test('localizes captured shower wording: '+english,async()=>{
        const {result,scope,logs}=await run({binary:true,showerCard:true,cardBody:english});
        assert.deepEqual(Array.from(scope.readSlot15(result.body)),['附近有阵雨',chinese,1798084800,1798131600]);
        assert.match(JSON.stringify(logs),/中文化阵雨卡片 1 条/);
    });
}
test('invalid time is not translated',async()=>{
    const cardBody='Showers expected until 25:00 tomorrow.';
    const {result,scope,logs}=await run({binary:true,showerCard:true,cardBody});
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),['Showers in your area',cardBody,1798084800,1798131600]);
    assert.doesNotMatch(JSON.stringify(logs),/中文化阵雨卡片/);
});

test('two captured notices in one vector with shared title both translate independently',async()=>{
    const {result,scope,logs}=await run({binary:true,showerCard:true,cardBody:'Showers expected until 15:00.',extraCardBody:'Showers expected from 17:00 to 01:00 tomorrow.'});
    assert.deepEqual(Array.from(scope.readSlot15(result.body,0)),['附近有阵雨','预计阵雨持续至15:00。',1798084800,1798131600]);
    assert.deepEqual(Array.from(scope.readSlot15(result.body,1)),['附近有阵雨','预计17:00至明天01:00有阵雨。',1798088400,1798135200]);
    assert.match(JSON.stringify(logs),/中文化阵雨卡片 2 条/);
});
test('shared title with unrecognized card is preserved fail-closed',async()=>{
    const {result,scope,logs}=await run({binary:true,showerCard:true,cardBody:'Showers expected until 15:00.',extraCardBody:'Unrecognized shower message.'});
    assert.deepEqual(Array.from(scope.readSlot15(result.body,0)),['Showers in your area','Showers expected until 15:00.',1798084800,1798131600]);
    assert.deepEqual(Array.from(scope.readSlot15(result.body,1)),['Showers in your area','Unrecognized shower message.',1798088400,1798135200]);
    assert.doesNotMatch(JSON.stringify(logs),/中文化阵雨卡片/);
});

const aqMissingJSON=JSON.stringify({currentWeather:responseJSON.currentWeather,weatherAlerts:responseJSON.weatherAlerts});
const aqBackfillURL=aqiURL;
const aqClock=Date.parse('2026-12-24T22:02:00+08:00');
const aqFresh=new Date(aqClock-5*60000).toISOString();
const aqBackfill=(opts={})=>run({requestUrl:aqBackfillURL,appleAQI:'absent',responseText:aqMissingJSON,clock:aqClock,obsISO:aqFresh,...opts});
for(const binary of [false,true]) test('fills requested physically absent AQI from valid provider '+(binary?'FlatBuffer':'JSON'),async()=>{
    const {result,logs,scope}=await aqBackfill({binary});
    assert.ok(result.body,JSON.stringify(logs));
    const p=binary?scope.readWK3(result.body):JSON.parse(result.body).airQuality;
    assert.equal(binary?p.airQuality:p.index,87);
    assert.equal(p.scale,'EPA_NowCast');
    const m=binary?p.aqMetadata:p.metadata;
    assert.equal(m.providerName,'彩云天气');
    assert.equal(m.latitude,30);
    assert.equal(m.longitude,120);
    assert.equal(binary?m.reportedTime:Date.parse(m.reportedTime)/1000,Date.parse(aqFresh)/1000);
    assert.ok((binary?p.aqPollutants:p.pollutants).length);
    assert.match(logs.flat().join(' '),/AQI:已补齐/);
});
test('fills explicitly unavailable AQI placeholder in both encodings',async()=>{
    for(const binary of [false,true]){
        const {result,scope}=await aqBackfill({binary,appleAQI:'unavailable',responseText:JSON.stringify({...responseJSON,airQuality:{metadata:{temporarilyUnavailable:true},pollutants:[]}})});
        const p=binary?scope.readWK3(result.body):JSON.parse(result.body).airQuality;
        assert.equal(binary?p.airQuality:p.index,87);
    }
});
for(const [label,input] of [
    ['missing observation time',{missingObs:true}],
    ['stale observation time',{obsISO:new Date(aqClock-3*3600000).toISOString()}],
    ['future timestamp',{obsISO:new Date(aqClock+3600000).toISOString()}],
    ['wrong location',{providerLocation:[31,121]}],
    ['missing US reading',{missingUSAQI:true}],
    ['all pollutants invalid',{invalidPollutants:true}],
    ['provider error',{failed:true}],
    ['provider non-200',{providerStatus:503}],
    ['malformed payload',{providerMalicious:true}],
]){
    test('no backfill on '+label+' in either encoding',async()=>{
        for(const binary of [false,true]){
            const {result,logs}=await aqBackfill({binary,...input});
            assert.deepEqual(Object.keys(result),[],JSON.stringify(logs));
            assert.match(logs.flat().join(' '),/AQI:无数据/);
        }
    });
}
test('does not inject an unrequested AQI product',async()=>{
    for(const binary of [false,true]){
        const {result,scope}=await aqBackfill({binary,requestUrl:url});
        const p=binary?scope.readWK3(result.body):JSON.parse(result.body);
        assert.equal(p.airQuality,undefined);
    }
});
test('new AQI root coexists with preserved and translated slot 15',async()=>{
    const {result,scope,logs}=await aqBackfill({binary:true,showerCard:true,cardBody:'Showers expected until 01:00 tomorrow.'});
    const data=scope.readSelected(result.body);
    assert.equal(data.failures.length,0);
    assert.equal(data.json.airQuality.index,87);
    assert.deepEqual(Array.from(scope.readSlot15(result.body)),['附近有阵雨','预计阵雨持续至明天01:00。',1798084800,1798131600]);
    assert.equal(data.json.currentWeather.temperature,20);
    assert.match(logs.flat().join(' '),/AQI:已补齐/);
});
test('zero US AQI is a valid reading when fresh and supported',async()=>{
    const {result}=await aqBackfill({aqIndex:0});
    assert.equal(JSON.parse(result.body).airQuality.index,0);
});

test('accepts documented realtime response without separate AQ observation time, but does not fabricate yesterday data',async()=>{
    for(const binary of [false,true]){
        const history=persistent();
        const {result,scope,logs}=await aqBackfill({binary,history,missingObs:true,providerServerTime:Math.floor(aqClock/1000)-5});
        assert.ok(result.body,JSON.stringify(logs));
        const p=binary?scope.readWK3(result.body):JSON.parse(result.body).airQuality;
        assert.equal(binary?p.airQuality:p.index,87);
        assert.equal(binary?p.yesterday:p.previousDayComparison,'UNKNOWN');
        assert.equal((binary?p.aqMetadata:p.metadata).reportedTime,Math.floor(aqClock/1000)-5);
        assert.equal(storedRows(history).length,0);
        assert.match(logs.flat().join(' '),/实时响应时间，未提供独立观测时间/);
        assert.doesNotMatch(binary?'':result.body,/localReportedOnly/);
    }
});
for(const [label,input] of [
    ['stale realtime report',{missingObs:true,providerServerTime:Math.floor(aqClock/1000)-301}],
    ['future realtime report',{missingObs:true,providerServerTime:Math.floor(aqClock/1000)+121}],
    ['invalid explicit observation despite fresh report',{obsISO:'invalid',providerServerTime:Math.floor(aqClock/1000)}],
    ['wrong reversed location',{providerLocation:[120,30]}],
    ['missing US description',{blankUSDescription:true}],
]){
    test('backfill safely rejected: '+label,async()=>{
        const {result,logs}=await aqBackfill(input);
        assert.deepEqual(Object.keys(result),[],JSON.stringify(logs));
        assert.match(logs.flat().join(' '),/AQI:无数据/);
    });
}

test('backfilled and existing-city AQI use identical full schema and metadata for same valid reading',async()=>{
    for(const binary of [false,true]){
        const normal=await aqBackfill({binary,appleAQI:'present',responseText:JSON.stringify(responseJSON)});
        const filled=await aqBackfill({binary});
        const get=r=>binary?JSON.parse(JSON.stringify(r.scope.readSelected(r.result.body).json.airQuality)):JSON.parse(r.result.body).airQuality;
        const a=get(normal),b=get(filled);
        assert.deepEqual(b,a);
        assert.equal(b.metadata.providerName,'彩云天气');
        assert.equal(b.scale,'EPA_NowCast');
        assert.equal(typeof b.categoryIndex,'number');
        assert.equal(typeof b.index,'number');
        assert.ok(b.pollutants.every(p=>Number.isFinite(p.amount)&&typeof p.pollutantType==='string'&&typeof p.units==='string'));
    }
});
