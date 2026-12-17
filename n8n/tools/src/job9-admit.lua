-- ADMIT of one audio chunk (v9). The money part (the ledger, the bulk budget, the per-sign-in seconds) is audio9-admit.lua, verbatim, as the function money();
-- it reads KEYS 1..7 and ARGV 1..7. The rest is job7-admit.lua with the audio caps.
-- KEYS 1 job, 2 aud:rvz, 3 usage:<today>, 4 cfg:daily_units, 5 cfg:bulk_ratio, 6 aud:sid:<sid>:<day>, 7 cfg:audio_sid_seconds, 8 sth:jobx:<execution>, 9 sth:jobs:n:<day>,
--      10 cfg:jobs_max_running, 11 cfg:audio_max_running, 12 cfg:audio_off, 13 sth:jobs:run:audio, 14 sth:jobs:run:bulk, 15.. every other mode's running set (audio left out: it is in the bulk set)
-- ARGV 1 now (seconds), 2 R, 3 sec, 4 ledger member, 5 ledger seconds, 6 default ratio, 7 attempt, 8 key hash, 9 mode, 10 now (ms), 11 deadline (ms), 12 record ttl, 13 total cap,
--      14 grace (ms), 15 execution id, 16 job id, 17 jobx ttl, 18 reject ttl, 19 bulk cap, 20 reserve, 21 default audio cap, 22 jobx value
local function money()
-- money part only; sits after the v7 idempotency step 1 (keymismatch/duplicate) and the cap checks
local function int(x) local n=tonumber(x) if not n or n~=n or n<0 or n>1e12 then return nil end return math.floor(n+0.5) end
local now,R,sec,mem=int(ARGV[1]),int(ARGV[2]),int(ARGV[3]),ARGV[4]   -- mem = id:att:sid8:day:sec:R (R last)
if not now or not R or not sec then return 'bad' end
local ceil=int(redis.call('GET',KEYS[4]))
if not ceil or ceil<=0 then return 'budget' end                       -- M7: fail closed
local ratio=tonumber(redis.call('GET',KEYS[5]) or '') if not ratio or ratio~=ratio or ratio<0 or ratio>1 then ratio=tonumber(ARGV[6]) end
local pm=redis.call('HGET',KEYS[1],'rm')                              -- a lost earlier attempt: charge it once, then retry
if pm then local pa=redis.call('HGET',KEYS[1],'ra')
  if redis.call('HSETNX',KEYS[1],'sd'..pa,now)==1 then redis.call('INCRBY',KEYS[3],int(string.match(pm,':(%d+)$')) or R) redis.call('EXPIRE',KEYS[3],259200) end
  redis.call('ZREM',KEYS[2],pm) end
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)                     -- expired reservations heal themselves
local sum=0 for _,m in ipairs(redis.call('ZRANGE',KEYS[2],0,-1)) do sum=sum+(int(string.match(m,':(%d+)$')) or 270000) end
if (int(redis.call('GET',KEYS[3])) or 0)+sum+R>math.floor(ceil*ratio) then return 'quota' end
local used=redis.call('INCRBY',KEYS[6],sec) redis.call('EXPIRE',KEYS[6],172800)
if used>(int(redis.call('GET',KEYS[7])) or 14400) then redis.call('DECRBY',KEYS[6],sec) return 'sid_day' end
redis.call('ZADD',KEYS[2],now+int(ARGV[5]),mem) redis.call('HSET',KEYS[1],'rm',mem,'ra',ARGV[7])
return 'admitted'
end
local c=redis.call('HMGET',KEYS[1],'kh','st','a','d') local att,now=tonumber(ARGV[7]),tonumber(ARGV[10])
if c[1] then
  if c[1]~=ARGV[8] then return {'keymismatch'} end
  local a=tonumber(c[3]) local lost=c[2]=='running' and now>tonumber(c[4])+tonumber(ARGV[14])
  if not ((c[2]=='rejected' and att==a) or ((c[2]=='failed' or lost) and att==a+1)) then return {'duplicate',c[2]} end
  if lost then redis.call('ZREM',KEYS[13],ARGV[16]..':'..c[3]) redis.call('ZREM',KEYS[14],ARGV[16]..':'..c[3])
    -- M6: the lost attempt is charged HERE, before any refusal below can end the script (a refused retry used to leave attempt 1 uncharged and cut the record to the 1 h reject TTL).
    -- Same step as in money(); the settle marker makes the second run in money() a no-op.
    local pm=redis.call('HGET',KEYS[1],'rm')
    if pm then local pa=redis.call('HGET',KEYS[1],'ra')
      if redis.call('HSETNX',KEYS[1],'sd'..pa,ARGV[1])==1 then
        local n=tonumber(string.match(pm,':(%d+)$')) if not n or n~=n or n<0 or n>1e12 then n=tonumber(ARGV[2]) end
        if n and n==n and n>=0 and n<=1e12 then redis.call('INCRBY',KEYS[3],math.floor(n+0.5)) redis.call('EXPIRE',KEYS[3],259200) end
      end
      redis.call('ZREM',KEYS[2],pm) end
  end
end
local o=tonumber(redis.call('GET',KEYS[10]) or '') local cap=tonumber(ARGV[13]) if o then cap=math.max(0,math.min(o,12)) end
local function rej(code) redis.call('HSET',KEYS[1],'kh',ARGV[8],'m',ARGV[9],'st','rejected','a',att,'c',now,'e',code) redis.call('EXPIRE',KEYS[1],ARGV[18]) end
if cap==0 then rej('{"code":"STH-JOB-503"}') return {'off'} end
local ao=redis.call('GET',KEYS[12]) if ao then ao=string.match(ao,'^%s*(.-)%s*$') end   -- L5: trimmed, as the budget reply does
if ao and ao~='' and ao~='0' then rej('{"code":"STH-AUD-503","reason":"off"}') return {'audio_off'} end
local mine=redis.call('ZCOUNT',KEYS[13],'('..ARGV[10],'+inf') local bulk=redis.call('ZCOUNT',KEYS[14],'('..ARGV[10],'+inf') local total=bulk
for i=15,#KEYS do total=total+redis.call('ZCOUNT',KEYS[i],'('..ARGV[10],'+inf') end
redis.call('ZREMRANGEBYSCORE',KEYS[13],'-inf',ARGV[10]) redis.call('ZREMRANGEBYSCORE',KEYS[14],'-inf',ARGV[10])
local ac=tonumber(redis.call('GET',KEYS[11]) or '') if ac then ac=math.max(1,math.min(ac,2)) else ac=tonumber(ARGV[21]) end
if mine>=ac then rej('{"code":"STH-AUD-409","reason":"running"}') return {'running'} end
local bl=math.min(tonumber(ARGV[19]),math.max(1,cap-tonumber(ARGV[20])))
if total>=cap or bulk>=bl then rej('{"code":"STH-JOB-429"}') redis.call('HINCRBY',KEYS[9],'busy',1) redis.call('EXPIRE',KEYS[9],2592000) return {'busy'} end
local r=money()
if r=='budget' then rej('{"code":"STH-AUD-503","reason":"budget"}') return {'budget'} end
if r=='quota' then rej('{"code":"STH-QUOTA-430","reason":"audio"}') return {'quota'} end
if r=='sid_day' then rej('{"code":"STH-AUD-429","reason":"sid_day"}') return {'sid_day'} end
if r~='admitted' then rej('{"code":"STH-SRV-500"}') return {'bad'} end
if c[1] then redis.call('HDEL',KEYS[1],'f','fa','rb') end
redis.call('HSET',KEYS[1],'kh',ARGV[8],'m',ARGV[9],'st','running','a',att,'s',now,'d',ARGV[11],'x',ARGV[15],'e','')
redis.call('HSETNX',KEYS[1],'c',now) redis.call('EXPIRE',KEYS[1],ARGV[12])
local slot=ARGV[16]..':'..att local score=tonumber(ARGV[11])+tonumber(ARGV[14])
redis.call('ZADD',KEYS[13],score,slot) redis.call('EXPIRE',KEYS[13],86400) redis.call('ZADD',KEYS[14],score,slot) redis.call('EXPIRE',KEYS[14],86400)
redis.call('SET',KEYS[8],ARGV[22],'EX',ARGV[17])
redis.call('HINCRBY',KEYS[9],'admitted',1) redis.call('EXPIRE',KEYS[9],2592000)
return {'admitted'}
