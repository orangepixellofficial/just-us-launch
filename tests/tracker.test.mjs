import test from 'node:test';
import assert from 'node:assert/strict';
import {relationshipStats,trackerDateError,trackerToday} from '../public/chat11.js';

test('tracker rejects five digit years, impossible days and future dates',()=>{
 for(const value of ['20024-11-10','2024-02-30','2025-02-29','0000-12-18','2026-12-19']){
  assert.ok(trackerDateError(value,'2026-12-18'));
  assert.equal(relationshipStats(value,'2026-12-18'),null);
 }
 assert.equal(trackerDateError('2024-11-10','2026-12-18'),'');
 assert.equal(trackerDateError('','2026-12-18'),'');
});
test('relationship duration and next anniversary are calculated from calendar dates',()=>{
 assert.deepEqual(relationshipStats('2024-11-10','2026-12-18'),{years:2,months:1,days:8,totalDays:768,nextDate:'2027-11-10',untilAnniversary:327});
});
test('first day and anniversary day are zero day counts when applicable',()=>{
 assert.deepEqual(relationshipStats('2026-12-18','2026-12-18'),{years:0,months:0,days:0,totalDays:0,nextDate:'2026-12-18',untilAnniversary:0});
 const a=relationshipStats('2024-12-18','2026-12-18');
 assert.equal(a.years,2);assert.equal(a.days,0);assert.equal(a.untilAnniversary,0);
});
test('leap dates and month ends clamp to last valid day',()=>{
 const a=relationshipStats('2024-02-29','2025-02-28');
 assert.equal(a.years,1);assert.equal(a.months,0);assert.equal(a.days,0);assert.equal(a.nextDate,'2025-02-28');
 const b=relationshipStats('2025-01-31','2025-02-28');assert.equal(b.months,1);assert.equal(b.days,0);
});
test('calendar day count ignores daylight-saving changes and UTC date is shared',()=>{
 assert.equal(relationshipStats('2026-03-07','2026-03-09').totalDays,2);
 assert.equal(trackerToday(new Date('2026-12-18T01:30:00+05:30')),'2026-12-17');
});
