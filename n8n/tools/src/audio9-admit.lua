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
