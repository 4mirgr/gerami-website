import {boundedBytes} from './bounded-bytes.mjs';
import {isBrand, matchesQuery, plain} from './image-subjects.mjs';

const licences = {
  'cc-0': {
    label: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    accepted: /^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0(?:\/(?:legalcode)?)?$/
  },
  pdm: {
    label: 'Public Domain Mark', url: 'https://creativecommons.org/publicdomain/mark/1.0/',
    accepted: /^https?:\/\/creativecommons\.org\/(?:publicdomain\/mark\/1\.0|share-your-work\/public-domain\/pdm)\/?$/
  }
};
const unsuitable = /\b(?:advertis\w*|promotional|trade cards?|ephemera|broadsides?|posters?|caricatures?|satir\w*|cartoons?|newspaper clippings?|portraits?|title pages?|frontispieces?|pamphlets?|periodicals?|instruction manuals?|sheet music|ex[- ]libris|treatises?|monographs?|bibliograph\w*|patent medicines?)\b/i;

function wellcomeImage(item, query) {
  const work = item?.source;
  if (item?.type !== 'Image' || work?.type !== 'Work' || !/^[a-z0-9]{8}$/.test(work.id)) return null;
  const title = plain(work.title);
  const genres = Array.isArray(work.genres) ? work.genres.map(genre => plain(genre.label)).join(' ') : '';
  if (/\b(?:books?|printed texts?)\b/i.test(genres) || !title || unsuitable.test(title + ' ' + genres) || isBrand(title) || !matchesQuery(title, query)) return null;
  if (!Array.isArray(item.locations)) return null;
  for (const location of item.locations) {
    if (location?.locationType?.id !== 'iiif-image' ||
        !Array.isArray(location.accessConditions) || !location.accessConditions.some(access => access?.method?.id === 'view-online' && access?.status?.id === 'open')) continue;
    const licence = Object.hasOwn(licences, location.license?.id) && licences[location.license.id];
    if (!licence || !licence.accepted.test(location.license.url)) continue;
    const endpoint = /^https:\/\/iiif\.wellcomecollection\.org\/image\/([A-Za-z0-9][A-Za-z0-9_-]{0,150}(?:\.jp2)?)\/info\.json$/.exec(location.url);
    if (!endpoint) continue;
    return {
      url: 'https://iiif.wellcomecollection.org/image/' + endpoint[1] + '/full/!800,800/0/default.jpg',
      label: title.slice(0, 120),
      provenance: {
        kind: 'public-domain', provider: 'Wellcome Collection', source: 'https://wellcomecollection.org/works/' + work.id,
        description: title.slice(0, 350), license: licence.label, license_url: licence.url, credit: plain(location.credit).slice(0, 160)
      }
    };
  }
  return null;
}

export async function fallbackImages(queries, {remote, signal}) {
  if (signal?.aborted) return [];
  const terms = [...new Set(queries.filter(query => typeof query === 'string' && query.length <= 100).map(query => query.trim()).filter(Boolean))].slice(0, 3);
  const requests = terms.map(async query => {
    const params = new URLSearchParams({query, 'locations.license': 'cc-0,pdm', pageSize: '12', include: 'source.genres'});
    const response = await remote('https://api.wellcomecollection.org/catalogue/v2/images?' + params, {signal, redirect:'error'});
    const catalogue = JSON.parse(new TextDecoder().decode(await boundedBytes(response, 220000)));
    if (!Array.isArray(catalogue.results)) return [];
    return catalogue.results.slice(0, 12).map(item => wellcomeImage(item, query)).filter(Boolean);
  });
  const result = [];
  for (const request of await Promise.allSettled(requests)) {
    if (request.status !== 'fulfilled') continue;
    for (const image of request.value) {
      if (!result.some(other => other.url === image.url || other.provenance.source === image.provenance.source)) result.push(image);
    }
  }
  return result;
}
