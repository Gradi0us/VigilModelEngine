let wasm;
export async function measureStretch(rest, deformed, edges) {
  if (rest.length !== deformed.length || rest.length % 3 || edges.length % 2)
    throw new RangeError('Invalid vertex or edge array');
  wasm ??= fetch(new URL('./mesh-quality.wasm', import.meta.url))
    .then(response => { if (!response.ok) throw new Error('Missing mesh-quality.wasm'); return response.arrayBuffer(); })
    .then(bytes => WebAssembly.instantiate(bytes));
  const module = await wasm.catch(error => { wasm = undefined; throw error; });
  const measure = module.instance.exports.edge_stretch;
  let maxStretch = 0, overDouble = 0, edgeCount = 0;
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i] * 3, b = edges[i+1] * 3;
    if (a < 0 || b < 0 || a + 2 >= rest.length || b + 2 >= rest.length) throw new RangeError('Invalid edge index');
    const ratio = measure(rest[a]-rest[b],rest[a+1]-rest[b+1],rest[a+2]-rest[b+2],
      deformed[a]-deformed[b],deformed[a+1]-deformed[b+1],deformed[a+2]-deformed[b+2]);
    if (!Number.isFinite(ratio)) throw new RangeError('Nonfinite vertex');
    if (ratio === 0 && rest[a] === rest[b] && rest[a+1] === rest[b+1] && rest[a+2] === rest[b+2]) continue;
    maxStretch = Math.max(maxStretch,ratio);
    overDouble += Number(ratio > 2);
    edgeCount++;
  }
  return {maxStretch,overDouble,edgeCount};
}
