# blender -b --factory-startup -P scripts/make-set.py
# Sculpts the still props and bakes candlelight with Cycles. Output: public/set/.
# App axes (x, y up, z toward reader) map to Blender (x, -z, y).
import bpy, math, random, os, time
from mathutils import Vector
OUT = os.path.join(os.getcwd(), 'public', 'set'); T0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        pr.compute_device_type = kind; pr.get_devices()
        for d in pr.devices: d.use = d.type == kind
        if any(d.use for d in pr.devices): S.cycles.device = 'GPU'; print('DEVICE', kind); break
    except Exception as e: print(kind, e)
S.cycles.use_denoising = True; S.cycles.sample_clamp_indirect = 4
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True

def mat(name, **k):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    for n, v in k.items(): b.inputs[n.replace('_', ' ')].default_value = v
    return m
def obj(name, verts, faces, m=None, smooth=True, col=True):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update(); o = bpy.data.objects.new(name, me); S.collection.objects.link(o)
    if m: me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o
def spline(p, n=8):  # Catmull-Rom through profile points; None marks a crease
    out = []
    for run in p:
        for i in range(len(run) - 1):
            a, b, c, d = run[max(0, i-1)], run[i], run[i+1], run[min(len(run)-1, i+2)]
            for k in range(n):
                t = k / n; out.append(tuple(0.5*((2*b[j])+(-a[j]+c[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(-a[j]+3*b[j]-3*c[j]+d[j])*t**3) for j in (0, 1)))
        out.append(run[-1])
    return out
def lathe(name, prof, m, seg=96, wob=0):
    v = []; f = []
    for r, z in prof:
        for s in range(seg):
            a = 2*math.pi*s/seg; q = max(r, 0.0004) * (1 + wob*math.sin(3*a+z*4)); v.append((q*math.cos(a), q*math.sin(a), z))
    for i in range(len(prof)-1):
        for s in range(seg): f.append((i*seg+s, i*seg+(s+1) % seg, (i+1)*seg+(s+1) % seg, (i+1)*seg+s))
    o = obj(name, v, f, m)
    uv = o.data.uv_layers.new()
    for p in o.data.polygons:
        i = p.index // seg; s = p.index % seg
        for li, (ds, di) in zip(p.loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[li].uv = ((s+ds)/seg*3, (i+di)/len(prof)*2)
    return o
def active(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

wax = mat('wax', Base_Color=(.86, .72, .47, 1), Roughness=.42, Subsurface_Weight=1, Subsurface_Scale=.16); wax.node_tree.nodes['Principled BSDF'].inputs['Subsurface Radius'].default_value = (1, .42, .14)
brass = mat('brass', Base_Color=(.72, .45, .16, 1), Metallic=1, Roughness=.32)
glaze = mat('glaze', Base_Color=(.02, .035, .05, 1), Roughness=.12)
wood = mat('wood', Base_Color=(.11, .055, .028, 1), Roughness=.5)
feather = mat('feather', Base_Color=(.75, .68, .55, 1), Roughness=.8)

def candle(name, x, y, z0, h, r, seed):
    R = random.Random(seed); SEG = 90; rows = 70; v = []; f = []
    lip = lambda a: .05*math.sin(a*2+seed)+.028*math.sin(a*5+seed*2)
    prof = [(r*1.04, 0)] + [(r*(1.02-.05*k/rows), h*k/rows) for k in range(1, rows)]
    for q, z in prof:
        for s in range(SEG):
            a = 2*math.pi*s/SEG; t = z/h; w = 1+.012*math.sin(a*4+z*9)+.02*math.sin(a*2+z*3+seed); v.append((q*w*math.cos(a), q*w*math.sin(a), z+lip(a)*max(0, t-.6)*2))
    top = [(.95, .012), (.88, .004), (.76, -.05), (.5, -.075), (.22, -.08), (.002, -.08)]
    for q, dz in top:
        for s in range(SEG): a = 2*math.pi*s/SEG; v.append((r*q*math.cos(a), r*q*math.sin(a), h+dz+lip(a)*.8*max(0, (q-.6)/.4)))
    n = len(prof)+len(top)
    for i in range(n-1):
        for s in range(SEG): f.append((i*SEG+s, i*SEG+(s+1) % SEG, (i+1)*SEG+(s+1) % SEG, (i+1)*SEG+s))
    f.append(tuple(reversed(range(SEG)))); f.append(tuple((n-1)*SEG+s for s in range(SEG)))
    parts = [obj(name, v, f, wax)]
    for k in range(17):  # runs of wax: a tapering string of beads, fused by the remesh
        a = R.random()*2*math.pi; L = h*(.16+.62*R.random()**1.6); w = .019+.02*R.random(); m = max(6, int(L/.018)); a2 = a
        for i in range(m+1):
            t = i/m; a2 += (R.random()-.5)*.03; rr = r*(1.0-.02*t); q = w*(.72+.25*math.sin(t*5+k)) if t < .9 else w*1.35
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=7, radius=q, location=(rr*math.cos(a2), rr*math.sin(a2), h+lip(a)*.8-.015-L*t)); parts.append(bpy.context.object)
    if z0 < .2:  # a puddle where it meets the desk
        for k in range(26):
            a = R.random()*6.283; q = r*(.95+.34*R.random()); bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=.05+.05*R.random(), location=(q*math.cos(a), q*math.sin(a), .004)); bpy.context.object.scale.z = .42; parts.append(bpy.context.object)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    o = parts[0]; bpy.context.view_layer.objects.active = o; bpy.ops.object.join(); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .0085; m.use_smooth_shade = True
    m = o.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 7
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = .22
    bpy.ops.object.convert(target='MESH'); o.data.materials.clear(); o.data.materials.append(wax); bpy.ops.object.shade_smooth()
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.004); bpy.ops.object.mode_set(mode='OBJECT')
    o.location = (x, y, z0); print(name, 'tris', len(o.data.polygons))
    l = bpy.data.lights.new(name+'L', 'POINT'); l.energy = 46; l.color = (1, .56, .22); l.shadow_soft_size = .045; lo = bpy.data.objects.new(name+'L', l); lo.location = (x, y, z0+h+.2); S.collection.objects.link(lo)
    return o

tall = candle('waxTall', -3.35, 1.75, .36, 1.08, .2, 2); short = candle('waxShort', -2.5, 2.7, 0, .6, .25, 5)
hold = lathe('holder', spline([[(0, .0), (.5, .0), (.6, .008), (.64, .03)], [(.64, .03), (.695, .085), (.715, .098), (.708, .112)], [(.708, .112), (.68, .108), (.6, .05), (.5, .036), (.3, .04), (.21, .052)], [(.21, .052), (.2, .075), (.15, .09), (.105, .13), (.09, .165)], [(.09, .165), (.15, .18), (.165, .2), (.15, .22), (.09, .235)], [(.09, .235), (.105, .275), (.18, .315), (.245, .335)], [(.245, .335), (.262, .345), (.262, .365), (.245, .372)], [(.245, .372), (.236, .4), (.238, .5), (.25, .53)], [(.25, .53), (.262, .54), (.258, .552), (.236, .55), (.228, .5), (.222, .37), (0, .362)]], 5), brass)
hold.location = (-3.35, 1.75, 0)
# finger loop and thumb rest
bpy.ops.mesh.primitive_torus_add(major_radius=.15, minor_radius=.024, major_segments=64, minor_segments=18, location=(-4.13, 1.52, .16), rotation=(math.pi/2, 0, .3)); loop = bpy.context.object; loop.name = 'holderLoop'; loop.data.materials.append(brass); bpy.ops.object.shade_smooth()
pot = lathe('inkpot', spline([[(0, 0), (.24, 0), (.29, .012)], [(.29, .012), (.345, .07), (.362, .16), (.33, .25), (.24, .325), (.165, .355)], [(.165, .355), (.148, .38), (.146, .43)], [(.146, .43), (.19, .452), (.202, .474), (.188, .494), (.15, .494)], [(.15, .494), (.122, .47), (.12, .38), (.16, .33), (.2, .27), (0, .265)]], 7), glaze, wob=.004)
pot.location = (3.15, 1.75, 0)

# A goose quill, barb by barb, on a gently bowed shaft.
R = random.Random(4); v = []; f = []; uv = []; Ln = 2.05
shaft = lambda t: Vector((.05*math.sin(t*2.6), .30*t*t, Ln*t))
def quad(a, b, c, d, u): 
    i = len(v); v.extend((a, b, c, d)); f.append((i, i+1, i+2, i+3)); uv.append(u)
for i in range(40):
    t, t2 = i/40, (i+1)/40; r1, r2 = .021*(1-t*.86), .021*(1-t2*.86)
    for s in range(8):
        a, b = 2*math.pi*s/8, 2*math.pi*(s+1)/8; quad(*[shaft(q)+Vector((r*math.cos(g), r*math.sin(g), 0)) for q, r, g in ((t, r1, a), (t, r1, b), (t2, r2, b), (t2, r2, a))], (.5, t))
for side in (-1, 1):
    n = 560; clump = 0; lift = 0
    for i in range(n):
        t = .34+.655*i/n; e = (t-.34)/.655
        if R.random() < .028: clump = (R.random()-.4)*.16
        clump *= .965
        width = (.125 if side < 0 else .235)*min(1, (e*7)**.7+.05)*(1-max(0, (e-.72)/.28)**2*.86)*(1+clump*.25)
        p = shaft(t); prev = p; sw = .62+.35*e+clump; w = .0052; K = 5
        for k in range(K):
            q = (k+1)/K; q0 = k/K; nx = p+Vector((side*width*q, .05*q*q+.012*math.sin(i*.05), width*sw*(q**1.25)*1.35+R.random()*.002))
            quad(prev-Vector((0, 0, w*(1-q0*.45))), prev+Vector((0, 0, w*(1-q0*.45))), nx+Vector((0, 0, w*(1-q*.45))), nx-Vector((0, 0, w*(1-q*.45))), (.5+side*q*.5, t)); prev = nx
quill = obj('quill', [tuple(p) for p in v], f, feather, smooth=False); l = quill.data.uv_layers.new()
for p, u in zip(quill.data.polygons, uv):
    for li in p.loop_indices: l.data[li].uv = u
quill.location = (3.09, 1.72, .27); quill.rotation_euler = (-.42, .52, .35)

# Room and desk, used only for the bakes.
desk = obj('desk', [(-8, -8, 0), (8, -8, 0), (8, 8, 0), (-8, 8, 0)], [(0, 1, 2, 3)], wood, False); l = desk.data.uv_layers.new()
for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): l.data[i].uv = c
W.node_tree.nodes['Background'].inputs[0].default_value = (.02, .012, .008, 1)

def bake(o, name, size, samples, type_, flt=frozenset(), hdr=False, m=None):
    t = time.time(); im = bpy.data.images.new(name, size, size, float_buffer=True); mt = m or o.data.materials[0]; nt = mt.node_tree; n = nt.nodes.new('ShaderNodeTexImage'); n.image = im; nt.nodes.active = n
    active(o); S.cycles.samples = samples; S.render.bake.margin = 10
    kw = dict(pass_filter=set(flt)) if flt else {}
    bpy.ops.object.bake(type=type_, **kw); nt.nodes.remove(n); print('BAKED', name, round(time.time()-t, 1), 's'); return im
def save(im, path, gain=1.0, gamma=True):
    import numpy as np
    a = np.empty(len(im.pixels), dtype=np.float32); im.pixels.foreach_get(a); a = a.reshape(-1, 4); c = np.clip(a[:, :3]*gain, 0, 1); a[:, :3] = np.where(c <= .0031308, c*12.92, 1.055*c**(1/2.4)-.055); a[:, 3] = 1
    o = bpy.data.images.new(path, im.size[0], im.size[1]); o.colorspace_settings.name = 'Non-Color'; o.pixels.foreach_set(a.ravel()); o.filepath_raw = os.path.join(OUT, path); o.file_format = 'JPEG' if path.endswith('jpg') else 'PNG'; o.save(quality=92)
    print('SAVED', path, 'max', float(np.percentile(c/gain, 99.5)))
for o in (tall, short) if os.environ.get('SET_ONLY') != 'desk' else (): save(bake(o, o.name, 1024, 192, 'COMBINED'), o.name+'.jpg', .55)
white = mat('white', Base_Color=(.8, .8, .8, 1), Roughness=1); desk.data.materials[0] = white
save(bake(desk, 'deskLight', 1024, 256, 'DIFFUSE', {'DIRECT', 'INDIRECT'}, m=white), 'deskLight.jpg', 1.0)
if os.environ.get('SET_ONLY') == 'desk': raise SystemExit
desk.data.materials[0] = wood

# The room as the gold sees it: hearth glow, a tall dim window, lamplit shelves.
def panel(loc, sx, sz, col, k):
    m = bpy.data.materials.new('p'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); e.inputs[1].default_value = k; nt.links.new(e.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc); o = bpy.context.object; o.scale = (sx, sz, 1); o.rotation_euler = (Vector((0, 0, 1))-Vector(loc)).to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(m)
wall = mat('wall', Base_Color=(.10, .06, .04, 1), Roughness=.85)
bpy.ops.mesh.primitive_cube_add(size=24, location=(0, 0, 9)); bpy.context.object.data.materials.append(wall); desk.scale = (.62, .5, 1)
for i in range(5):
    for k in range(34):
        g = .10+.08*R.random(); b = mat('bk', Base_Color=(g*(1+R.random()), g*.6, g*.4, 1), Roughness=.6); bpy.ops.mesh.primitive_cube_add(size=1, location=(-8+k*.48, 10.6, -1+i*2.3)); c = bpy.context.object; c.scale = (.2+.2*R.random(), .8, 1.2+.7*R.random()); c.data.materials.append(b)
panel((-9, 3, 3), 4, 3.4, (1, .42, .13), 9); panel((9, 6, 5), 2.2, 6, (.45, .6, 1), 1.6); panel((1, -3, 11), 6, 5, (1, .68, .38), 2.6); panel((4, -10, 4), 5, 2.4, (1, .6, .3), 2.2); panel((-3, 5, 11), 3, 3, (1, .62, .3), 3)
cam = bpy.data.cameras.new('c'); cam.type = 'PANO'; cam.panorama_type = 'EQUIRECTANGULAR'; co = bpy.data.objects.new('c', cam); co.location = (0, 0, .9); co.rotation_euler = (math.pi/2, 0, 0); S.collection.objects.link(co); S.camera = co
S.render.resolution_x, S.render.resolution_y = 1024, 512; S.cycles.samples = 256; S.render.image_settings.file_format = 'HDR'; S.render.filepath = os.path.join(OUT, 'room.hdr'); S.view_settings.view_transform = 'Standard'
t = time.time(); bpy.ops.render.render(write_still=True); print('ROOM', round(time.time()-t, 1), 's')

bpy.ops.object.select_all(action='DESELECT')
for o in (tall, short, hold, loop, pot, quill): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'props.glb'), use_selection=True, export_materials='NONE', export_apply=True, export_yup=True)
print('TOTAL', round(time.time()-T0, 1), 's')
