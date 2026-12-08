import assert from 'node:assert/strict';
import {allTopics} from '../backend/editorial/functions/gerami-editorial/catalog.mjs';
import {guidelineEvidence} from '../backend/editorial/functions/gerami-editorial/clinical-evidence.mjs';

const required = ['cardio-afib', 'cardio-hf', 'cardio-htn', 'nephro-aki', 'nephro-ckd',
 'pulm-asthma', 'pulm-copd', 'pulm-pe', 'pulm-sleep', 'gi-bleed', 'gi-pancreatitis-acute',
 'endo-diabetes-complications', 'general-fluid-electrolyte', 'heme-cancer-infection', 'rheum-ra',
 'rheum-vasculitis', 'id-sepsis', 'crit-shock', 'poison-opioid', 'neuro-stroke'];
const publishers = new Set(['www.nice.org.uk', 'diabetesjournals.org', 'vasculitisfoundation.org', 'sccm.org', 'cpr.heart.org']);
const covered = new Set();
const documents = new Map();
for (const {source_id} of allTopics()) {
 const references = guidelineEvidence(source_id);
 if (references.length) covered.add(source_id);
 for (const reference of references) {
  assert.ok(reference.title && reference.id);
  const link = new URL(reference.url);
  assert.ok(link.protocol === 'https:' && publishers.has(link.hostname) && link.pathname !== '/');
  assert.ok(reference.statements.length >= 2 && reference.statements.every(s => /\p{Script=Arabic}/u.test(s)));
  if (documents.has(reference.id)) assert.deepEqual(reference, documents.get(reference.id));
  documents.set(reference.id, reference);
 }
}
for (const topic of required) assert.ok(covered.has(topic), topic);
assert.deepEqual(guidelineEvidence('unmapped-topic'), []);
assert.ok(!guidelineEvidence('nephro-aki').some(doc => /pancreatitis/i.test(doc.title)));
guidelineEvidence('cardio-afib')[0].statements.pop();
assert.equal(guidelineEvidence('cardio-afib')[0].statements.length, 3);
console.log('Verified scoped clinical evidence for ' + covered.size + ' catalog topics (' + documents.size + ' recommendation groups).');
