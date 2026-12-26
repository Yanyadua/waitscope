import test from 'node:test'
import assert from 'node:assert/strict'
import { measure, shorten, longestCall, defaultTurn } from '../src/measure.mjs'

const fixture = (pairs, ms=20) => ({
  timing:'events', ms, calls:pairs.map(([start,end])=>({start,end}))
})

test('touching intervals never overlap, zero spans never raise the peak', () => {
  const s = measure(fixture([[0,5],[5,10],[7,7],[10,20]]))
  assert.equal(s.peak,1)
  assert.equal(s.parallelMs,0)
  assert.equal(s.longestGap,null)
  assert.deepEqual(s.solo,[5,5,0,10])
})
test('a triple overlap contributes two extra copies but one parallel interval', () => {
  const t = fixture([[0,20],[5,15],[5,15]]), s = measure(t)
  assert.equal(s.peak,3)
  assert.equal(s.excessMs,20)
  assert.equal(s.parallelMs,10)
  assert.equal(s.sumMs,40)
  assert.deepEqual(s.solo,[10,0,0])
  assert.deepEqual(shorten(t,s,0,100).released,[{start:0,end:5},{start:15,end:20}])
  assert.equal(shorten(t,s,1,100).freedMs,0)
})
test('removing a tail uses its exact location, not a proportion of solo time', () => {
  const t = fixture([[0,12],[6,16]]), s = measure(t)
  assert.deepEqual(shorten(t,s,0,50),{newEnd:6,cutMs:6,freedMs:0,maskedMs:6,afterMs:16,released:[]})
  assert.equal(shorten(t,s,0,75).freedMs,3)
  assert.equal(shorten(t,s,0,0).afterMs,16)
  for (const p of [105,-1,3.01,NaN]) assert.throws(()=>shorten(t,s,0,p),/invalidScenario/)
  assert.throws(()=>shorten(t,s,10,40),/invalidScenario/)
})
test('no calls, no time and conflicting clocks are distinct outcomes', () => {
  const empty = fixture([])
  assert.equal(measure(empty).longestGap.end,20)
  assert.equal(measure(fixture([],0)).peak,0)
  const replay = {...fixture([[0,10]]),timing:'unplaced'}
  assert.equal(measure(replay),null)
  assert.equal(longestCall(replay),-1)
  assert.equal(defaultTurn({turns:[replay,empty,fixture([[1,3]],5)]}),2)
})
test('randomized sweep and shortening agree with an independent 1 ms oracle', () => {
  let seed = 1941
  const next = n => {seed = (seed*16807)%2147483647; return seed%n}
  for (let trial=0;trial<1000;trial++) {
    const ms = next(80)+1
    const pairs = Array.from({length:next(15)},()=>[next(ms+1),next(ms+1)].sort((a,b)=>a-b))
    const t = fixture(pairs,ms), s = measure(t)
    const ticks = Array.from({length:ms},(_,x)=>pairs.map(([a,b],i)=>a<=x && x<b ? i : -1).filter(i=>i>=0))
    const expected = ticks.filter(c=>c.length).length
    assert.equal(s.coveredMs,expected)
    assert.equal(s.peak,Math.max(...ticks.map(c=>c.length)))
    assert.equal(s.parallelMs,ticks.filter(c=>c.length>=2).length)
    assert.equal(s.sumMs,ticks.reduce((sum,c)=>sum+c.length,0))
    assert.equal(s.excessMs,s.sumMs-expected)
    assert.equal(s.uncoveredMs,ms-expected)
    const gaps = ticks.map(c=>c.length ? '1' : '0').join('').split('1')
    const longest = Math.max(...gaps.map(g=>g.length))
    assert.equal(s.longestGap ? s.longestGap.end-s.longestGap.start : 0,longest)
    pairs.forEach(([start,end],i)=>{
      const percent = next(101), clip = Math.round((end-start)*percent/100)
      const remain = ticks.filter((calls,x)=>calls.some(j=>j!==i || x<end-clip)).length
      const w = shorten(t,s,i,percent)
      assert.equal(w.afterMs,remain)
      assert.equal(w.freedMs,expected-remain)
      assert.equal(w.maskedMs+w.freedMs,clip)
      assert.equal(s.solo[i],ticks.filter(c=>c.length===1 && c[0]===i).length)
    })
  }
})
test('large nested fixture does not need a quadratic overlap matrix', () => {
  const t = fixture(Array.from({length:25_000},(_,i)=>[i,50000-i]),50000)
  const s = measure(t)
  assert.equal(s.peak,25000)
  assert.equal(s.solo[0],2)
  assert.equal(s.coveredMs,50000)
})

test('large visual traces are bounded without rounding the calculations',async()=>{
  const {bands}=await import('../src/present.mjs')
  const t=fixture(Array.from({length:3000},(_,i)=>[i*2,i*2+1]),6000)
  const s=measure(t)
  assert.ok(bands(s.segments,t.ms).length<=1600)
  assert.equal(s.coveredMs,3000)
  assert.equal(s.segments.length,6000)
})
