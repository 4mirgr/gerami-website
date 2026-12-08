import assert from 'node:assert/strict';
import {fallbackImages} from '../backend/editorial/functions/gerami-editorial/image-fallback.mjs';

// Representative fields of a public-domain heart illustration from the Wellcome Images API.
const work = {
  id: 'qayexbqu', type: 'Work', genres: [{label: 'Lithographs'}],
  title: 'A diseased heart affected by a coronary thrombosis and an aneurysm. Chromolithograph by W. Gummelt, ca. 1897.'
};
const location = {
  url: 'https://iiif.wellcomecollection.org/image/V0010291/info.json', credit: 'Wellcome Collection',
  license: {id: 'pdm', label: 'Public Domain Mark', url: 'https://creativecommons.org/share-your-work/public-domain/pdm/'},
  locationType: {id: 'iiif-image'}, accessConditions: [{method: {id: 'view-online'}, status: {id: 'open'}}]
};
const item = {id: 't9bp8q6e', type: 'Image', source: work, locations: [location]};
const fromLocation = change => ({...item, locations: [{...location, ...change}]});
const fromTitle = title => ({...item, source: {...work, title, id:'abcd1234'}});
const rejected = [
  fromTitle('Plasmodium falciparum malaria: cerebral malaria'), fromTitle('Advertisement for a coronary thrombosis remedy'),
  fromTitle('Logo of a thrombosis clinic'), {...item, locations: [], thumbnail:location},
  fromLocation({license:{id:'cc-by', url:location.license.url}}),
  fromLocation({license:{id:'cc-0', url:location.license.url}}),
  fromLocation({accessConditions: [{method:{id:'view-online'},status:{id:'restricted'}}]}),
  fromLocation({url:location.url.replace('iiif.wellcomecollection.org','untrusted.example')}),
  fromLocation({url:location.url.replace('/info.json','/../info.json')}),
  fromLocation({url:location.url+'?redirect=external'}),
  {...item, source: {...work, genres:[{label:'Books'}]}},
];
for (const candidate of rejected) {
  const found = await fallbackImages(['thrombosis'], {remote:async () => Response.json({results:[candidate]})});
  assert.deepEqual(found,[]);
}
const data = [item, item, {...item,locations:[{...location,url:location.url.replace('V0010291','V0010292')}]}];
const requests = [];
const images = await fallbackImages(['thrombosis', 'coronary thrombosis','thrombosis','x'.repeat(101)], {
  remote: async (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, 'https://api.wellcomecollection.org');
    assert.equal(url.pathname, '/catalogue/v2/images');
    assert.equal(url.searchParams.get('locations.license'),'cc-0,pdm');
    assert.equal(options.redirect,'error');
    requests.push(url.searchParams.get('query'));
    return Response.json({results:data});
  }
});
assert.deepEqual(requests,['thrombosis','coronary thrombosis']);
assert.equal(images.length,1);
assert.equal(images[0].url,'https://iiif.wellcomecollection.org/image/V0010291/full/!800,800/0/default.jpg');
assert.equal(images[0].provenance.source,'https://wellcomecollection.org/works/qayexbqu');
assert.equal(images[0].provenance.license,'Public Domain Mark');
assert.equal(images[0].provenance.description,work.title);
const cc0 = fromLocation({license:{id:'cc-0',url:'https://creativecommons.org/publicdomain/zero/1.0/legalcode'}});
let count = 0;
const fallback = await fallbackImages(['irrelevant','oversize','thrombosis','ignored'],{remote:async () => {
  count++;
  if(count===1) throw Error('provider failed');
  if(count===2) return new Response(' '.repeat(230000));
  return Response.json({results:[cc0]});
}});
assert.equal(fallback[0].provenance.license,'CC0 1.0');
assert.equal(count,3);
assert.deepEqual(await fallbackImages(['thrombosis'],{signal:AbortSignal.abort(),remote:()=>assert.fail('cancelled')}),[]);
console.log('Wellcome fallback verified for institutional URLs, per-file rights, relevance, bounded search and deduplication.');
