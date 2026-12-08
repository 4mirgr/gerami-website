// Pages static assets can return the complete file even for a byte-range GET.
// Only called after the Echo gate authorizes the requested recording.
export async function echoCineRange(request, response, headers) {
  if (response.status !== 200 || !/^video\/(mp4|webm)(?:;|$)/i.test(headers.get('Content-Type') || '') ||
      (headers.has('Content-Encoding') && headers.get('Content-Encoding') !== 'identity')) return null;

  headers.set('Accept-Ranges', 'bytes');
  if (request.method !== 'GET' || !response.body) return null;
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('Range') || '');
  if (!range || !(range[1] || range[2])) return null;
  const condition = request.headers.get('If-Range');
  if (condition && !((condition.startsWith('"') && condition === headers.get('ETag')) ||
      (condition === headers.get('Last-Modified') && Number.isFinite(Date.parse(condition))))) return null;

  const first = range[1] ? Number(range[1]) : null;
  const last = range[2] ? Number(range[2]) : null;
  if (first !== null && last !== null && last < first) return null;
  // When Pages omits the length, determine it from the actual reviewed media.
  // The Echo build enforces an upper bound on the size of every recording.
  const declared = headers.get('Content-Length');
  const file = declared === null || !/^\d+$/.test(declared) ? await response.blob() : null;
  const size = file ? file.size : Number(declared);
  const start = first ?? Math.max(0, size - last);
  const end = first === null || last === null ? size - 1 : Math.min(last, size - 1);
  if (start >= size) {
    if (!file) await response.body.cancel();
    headers.set('Content-Range', 'bytes */' + size);
    headers.set('Content-Length', '0');
    return new Response(null, {status: 416, headers});
  }
  const length = end - start + 1;
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(length));
  if (file) return new Response(file.slice(start, end + 1), {status: 206, headers});
  if (length === size) return new Response(response.body, {status: 206, headers});

  // Stop reading once the requested bytes arrive. A two-byte capability probe
  // must not read the entire recording when Pages provides its length.
  const bytes = new Uint8Array(length);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (offset <= end) {
      const {value, done} = await reader.read();
      if (done) throw new Error('Echo recording ended before the requested range');
      const from = Math.max(start - offset, 0);
      if (from < value.length) {
        bytes.set(value.subarray(from, end + 1 - offset), Math.max(offset - start, 0));
      }
      offset += value.length;
    }
  } finally {
    await reader.cancel();
  }
  return new Response(bytes, {status: 206, headers});
}
