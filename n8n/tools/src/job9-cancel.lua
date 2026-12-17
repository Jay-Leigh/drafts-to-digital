local c=redis.call('HMGET',KEYS[1],'kh','st','m','a')
if not c[1] or c[1]~=ARGV[1] then return 'unknown' end
if c[2]=='running' or c[2]=='rejected' then
  redis.call('HSET',KEYS[1],'st','cancelled','f',ARGV[2]) redis.call('EXPIRE',KEYS[1],ARGV[3]) redis.call('DEL',KEYS[2])
  -- audio (H1): the slots (KEYS 3, 4) are NOT freed here. A cancel does not stop the Gemini call: it keeps running in this container and holds its audio / bulk / total slot
  -- and its ledger member until the settle (job9-store.lua) or the deadline + grace expiry removes them. KEYS 3 and 4 are passed for the v9 call shape and unused.
  return 'cancelled'
end
return c[2]
