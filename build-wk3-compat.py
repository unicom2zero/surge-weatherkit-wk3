"""Apply the four WK3 scalar slots confirmed in the upstream 2026-12-06 dev build."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
source = ROOT / 'weatherkit-wk3-local.js'
s = source.read_text()

for table, count in [('CurrentWeatherData', 33), ('DayWeatherConditions', 35), ('HourWeatherConditions', 25), ('DayPartForecast', 29)]:
    pattern = r'(?<!\w)' + table + r':\[((?:\{[^}]*\},?)+)\]'
    matches = list(re.finditer(pattern, s))
    assert len(matches) == 1 and matches[0][1].count('{name:') == count, table
    j = matches[0].end(1)
    s = s[:j] + f',{{name:"unknown{count + 1}",type:"ubyte",optional:true,keepAppleScalar:true}}' + s[j:]

def change(old, new):
    global s
    assert s.count(old) == 1, old
    s = s.replace(old, new)

# The generated classes predate the four fields. Read only the bounded offsets
# of the exact new named descriptors. The generic encoder already supports ubyte.
change('}else {const t=l(n[s.name]());void 0!==t&&(c[s.name]=t);}',
       '}else {const t=s.keepAppleScalar?(a?_.readUint8(b+a):void 0):l(n[s.name]());void 0!==t&&(c[s.name]=t);}')
change('            const old = prior?.[field.name];\n            if (v == null) continue;',
       '            const old = prior?.[field.name];\n'
       '            if (field.keepAppleScalar) {\n'
       '                if (old === undefined) delete result[field.name];\n'
       '                else result[field.name] = old;\n'
       '                continue;\n'
       '            }\n'
       '            if (v == null) continue;')
# A daily provider may omit a day-part. Keep that Apple day-part intact when it
# carries the new scalar and belongs to the same forecast day/part.
change('            if (v == null) continue;',
       '            if (v == null) {\n'
       '                if (old && types[field.type]?.some(f => f.keepAppleScalar && old[f.name] !== undefined)) result[field.name] = old;\n'
       '                continue;\n'
       '            }')
change('objectSize:d}=function(t,e){', 'objectSize:d}=function(t,e,tableName){')
change('throw new RangeError("Unrecognized WK3 fields; preserve product");',
       'throw new RangeError(`Unrecognized WK3 fields; preserve product [WK3SLOT table=${tableName} actual=${(a-4)/2} supported=${e.length}]`);')
change('objectSize:r}}(n,a),_=n.bb', 'objectSize:r}}(n,a,e),_=n.bb')
(ROOT / 'weatherkit-wk3-compat.js').write_text(s)
