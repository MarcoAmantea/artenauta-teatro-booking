import test from 'node:test';
import assert from 'node:assert/strict';
import {showReminder,fullShowReminder,smsMetrics,eveningGuideUrl} from './showReminder.mjs';
test('reminder uses the Theatre Diana guide and Rome time',()=>{
 const show={titolo:'Serata',data:'2026-11-14T20:00:00Z'};
 assert.match(showReminder(show),/Teatro Diana alle 21:00/);
 assert.ok(showReminder(show).includes(eveningGuideUrl()));
 assert.match(fullShowReminder(show),/Nocera Inferiore/);
 assert.equal(smsMetrics('a'.repeat(161)).segments,2);
});
