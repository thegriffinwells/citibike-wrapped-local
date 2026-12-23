// Offline A* over directed streets. Costs favor bike lanes and greenways.
import network from './network.js';

function delta(n) {
    let v = n < 0 ? ~(n << 1) : n << 1, s = '';
    while (v >= 32) {
        s += String.fromCharCode((v & 31) + 95);
        v >>>= 5;
    }
    return s + String.fromCharCode(v + 63);
}

export async function createRouter() {
    const stream = new Blob([Uint8Array.from(atob(network), c => c.charCodeAt(0))])
        .stream().pipeThrough(new DecompressionStream('gzip'));
    const [points, edges, docks] = await new Response(stream).json();
    const count = points.length / 2;
    // Compact adjacency lists. Only reset visited nodes between searches.
    const offset = new Uint32Array(count + 1);
    for (let i=0; i<edges.length; i+=3) offset[edges[i]+1]++;
    for (let i=1; i<=count; i++) offset[i] += offset[i-1];
    const cursor = offset.slice(), to = new Uint32Array(edges.length/3), cost = new Uint32Array(to.length);
    for (let i=0; i<edges.length; i+=3) {
        const j = cursor[edges[i]]++;
        to[j] = edges[i+1];
        cost[j] = edges[i+2];
    }
    const prev = new Int32Array(count), best = new Float64Array(count).fill(Infinity);
    const visited = [], heap = [];
    function search(start, end) {
        for (const n of visited) best[n] = Infinity;
        visited.length = heap.length = 0;
        const lat = points[2*end], lon = points[2*end+1];
        function push(n, parent, g) {
            if (g >= best[n]) return;
            if (best[n] === Infinity) visited.push(n);
            best[n] = g;
            prev[n] = parent;
            const y = (points[2*n]-lat)*1.11, x = (points[2*n+1]-lon)*0.84;
            const f = g + Math.sqrt(x*x+y*y);
            let i = heap.length;
            while (i > 0) {
                const p = (i-1)>>1;
                if (heap[p].f <= f) break;
                heap[i] = heap[p];
                i = p;
            }
            heap[i] = {n,f,g};
        }
        push(start, -1, 0);
        while (heap.length) {
            const {n,g} = heap[0], last = heap.pop();
            if (heap.length) {
                let i = 0;
                while (2*i+1 < heap.length) {
                    let j = 2*i+1;
                    if (heap[j+1]?.f < heap[j].f) j++;
                    if (heap[j].f >= last.f) break;
                    heap[i] = heap[j];
                    i = j;
                }
                heap[i] = last;
            }
            if (g !== best[n]) continue;
            if (n === end) {
                const path = [];
                for (let v=end; v!==-1; v=prev[v]) path.push(v);
                let y=0, x=0, line='';
                for (const v of path.reverse()) {
                    line += delta(points[2*v]-y) + delta(points[2*v+1]-x);
                    y = points[2*v];
                    x = points[2*v+1];
                }
                return line;
            }
            for (let i=offset[n]; i<offset[n+1]; i++) push(to[i],n,g+cost[i]);
        }
        return '';
    }
    const normalize = name => name.trim().toLowerCase().replace(/\s+/g,' ');
    const stations = new Map(Object.entries(docks).map(([name,id])=>[normalize(name),id]));
    const cache = new Map();
    return (from, dest) => {
        const a = stations.get(normalize(from)), b = stations.get(normalize(dest));
        if (a == null || b == null || a === b) return '';
        const key = a*count + b;
        if (!cache.has(key)) cache.set(key,search(a,b));
        return cache.get(key);
    };
}
