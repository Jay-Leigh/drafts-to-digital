if #KEYS==5 then
redis.call('ZREM',KEYS[3],ARGV[7]) redis.call('ZREM',KEYS[5],ARGV[7])
local c=redis.call('HMGET',KEYS[1],'st','a')
if c[1]~='running' then return c[1] or 'gone' end
if ARGV[2]~='succeeded' and c[2]~=ARGV[1] then return 'stale' end
if ARGV[2]=='succeeded' then redis.call('SET',KEYS[2],ARGV[4],'EX',ARGV[6]) end
redis.call('HSET',KEYS[1],'st',ARGV[2],'e',ARGV[3],'f',ARGV[5],'fa',ARGV[1],'rb',string.len(ARGV[4]))
redis.call('EXPIRE',KEYS[1],ARGV[6]) redis.call('HINCRBY',KEYS[4],ARGV[2],1) redis.call('EXPIRE',KEYS[4],2592000) return 'stored'
end
local function int(x) local n=tonumber(x) if not n or n~=n or n<0 or n>1e12 then return nil end return math.floor(n+0.5) end
local A=int(ARGV[8]) or int(ARGV[13]) or 0          -- junk A falls back to R, never to 0
local sidsec=int(ARGV[10]) or 0
redis.call('ZREM',KEYS[3],ARGV[7]) redis.call('ZREM',KEYS[5],ARGV[7])
local had=redis.call('EXISTS',KEYS[1])
if redis.call('HSETNX',KEYS[1],'sd'..ARGV[1],ARGV[5])==0 then return 'dup' end   -- marker BEFORE any state logic
if had==0 then redis.call('EXPIRE',KEYS[1],86400) end
if ARGV[9]~='' then redis.call('ZREM',KEYS[6],ARGV[9]) end                        -- release the live reservation
if A>0 then redis.call('INCRBY',KEYS[7],A) redis.call('EXPIRE',KEYS[7],259200)
elseif sidsec>0 then local cur=int(redis.call('GET',KEYS[8])) or 0 local d=math.min(cur,sidsec) if d>0 then redis.call('DECRBY',KEYS[8],d) end end
redis.call('HINCRBY',KEYS[9],'units',A) redis.call('EXPIRE',KEYS[9],2592000)
local c=redis.call('HMGET',KEYS[1],'st','a')                                      -- v7 state logic, unchanged, after the money
if c[1]~='running' then return 'settled:'..(c[1] or 'gone') end
if ARGV[2]~='succeeded' and c[2]~=ARGV[1] then return 'settled:stale' end
if ARGV[2]=='succeeded' then redis.call('SET',KEYS[2],ARGV[4],'EX',ARGV[12]) end
redis.call('HSET',KEYS[1],'st',ARGV[2],'e',ARGV[3],'f',ARGV[5],'fa',ARGV[1],'rb',string.len(ARGV[4]))
redis.call('EXPIRE',KEYS[1],ARGV[6]) redis.call('HINCRBY',KEYS[4],ARGV[2],1) redis.call('EXPIRE',KEYS[4],2592000) return 'settled:stored'
