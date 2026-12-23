"""Build the offline NYC cycling graph. Run with Python + osmium, a BBBike
NewYork.osm.pbf extract and a GBFS station_information.json snapshot."""
import base64, gzip, json, math, sys
from pathlib import Path
from collections import defaultdict
import osmium

source, stations = sys.argv[1:]
ids, points, edges = {}, [], []
def index(n):
    if n.ref not in ids:
        ids[n.ref] = len(points)
        points.append((round(n.lat*1e5),round(n.lon*1e5)))
    return ids[n.ref]

def distance(a,b):
    return math.hypot((a[0]-b[0])*1.11,(a[1]-b[1])*0.84)

class Network(osmium.SimpleHandler):
    def way(self,w):
        t=w.tags
        road=t.get('highway')
        if not road: return
        bike=t.get('bicycle')
        allowed=bike in ('designated','yes','permissive')
        if bike in ('no','private','dismount','use_sidepath') or t.get('access') in ('no','private') and not allowed: return
        if road not in ('cycleway','living_street','residential','tertiary','secondary','primary','unclassified','service','tertiary_link','secondary_link','primary_link') and not (allowed and road in ('pedestrian','path','footway','track')): return
        if t.get('service') in ('parking_aisle','driveway') and not allowed: return
        lanes=[t.get(k) for k in ('cycleway','cycleway:left','cycleway:right','cycleway:both')]
        factor=1 if road=='cycleway' or 'track' in lanes else 1.14 if 'lane' in lanes or allowed else 1.85 if road.startswith(('primary','secondary')) else 1.32
        one=t.get('oneway:bicycle') or t.get('oneway') or ('yes' if t.get('junction')=='roundabout' else 'no')
        if any((v or '').startswith('opposite') for v in lanes): one='no'
        last=None
        for node in w.nodes:
            if not node.location.valid() or not (40.53<node.lat<40.93 and -74.15<node.lon<-73.73):
                last=None
                continue
            cur=index(node)
            if last is not None and last!=cur:
                cost=max(1,round(distance(points[last],points[cur])*factor))
                if one!='-1': edges.append((last,cur,cost))
                if one not in ('yes','1','true'): edges.append((cur,last,cost))
            last=cur
Network().apply_file(source, locations=True, idx='sparse_mem_array')
def reachable(reverse):
    adj=defaultdict(list)
    for a,b,_ in edges:
        if reverse: a,b=b,a
        adj[a].append(b)
    stack=[min(adj,key=lambda i:distance(points[i],(4075000,-7399000)))]
    seen=set(stack)
    while stack:
        for i in adj[stack.pop()]:
            if i not in seen:
                seen.add(i)
                stack.append(i)
    return seen
keep=reachable(False)&reachable(True)
new={v:i for i,v in enumerate(sorted(keep))}
grid=defaultdict(list)
for i in new:
    y,x=points[i]
    grid[y//200,x//200].append(i)
feed=json.loads(Path(stations).read_text())
docks={}
for s in feed if isinstance(feed,list) else feed['data']['stations']:
    y,x=s['lat']*1e5,s['lon']*1e5
    choices=[i for dy in (-1,0,1) for dx in (-1,0,1) for i in grid[y//200+dy,x//200+dx]]
    if choices:
        d,i=min((distance((y,x),points[i]),i) for i in choices)
        if d<130: docks[s['name']]=new[i]
data=[[k for i in new for k in points[i]],[k for a,b,c in edges if a in new and b in new for k in (new[a],new[b],c)],docks]
print(len(points),len(new),len(docks),flush=True)
blob=gzip.compress(json.dumps(data,separators=(',',':')).encode(),compresslevel=5,mtime=0)
Path('site/network.js').write_text('// Street network © OpenStreetMap contributors, ODbL. See README.md.\nexport default "'+base64.b64encode(blob).decode()+'";\n')
